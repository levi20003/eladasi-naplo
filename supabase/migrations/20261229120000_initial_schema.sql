-- Eladási napló: séma, jogosultságok, függvények
create type public.item_status as enum ('stock','sold');

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  kind text not null default 'own' check (kind in ('own','biz')),
  trial_ends_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);
create table public.members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  label text not null default '',
  primary key (workspace_id, user_id)
);
create index members_user on public.members(user_id);
create table public.invites (
  token_hash text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);
create index invites_ws on public.invites(workspace_id);
-- Csak a fizetési webhook (service_role) írja.
create table public.subscriptions (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  plan text not null check (plan in ('month','year','biz')),
  status text not null,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  updated_at timestamptz not null default now()
);
create table public.items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  platform text not null default '' check (length(platform) <= 40),
  status public.item_status not null,
  buy_price integer not null default 0 check (buy_price between 0 and 100000000),
  buy_date date,
  sell_price integer check (sell_price between 0 and 100000000),
  sell_date date,
  costs integer not null default 0 check (costs between 0 and 100000000),
  proof boolean not null default false,
  receipt_path text,
  note text not null default '' check (length(note) <= 500),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (status = 'stock' or (sell_price is not null and sell_date is not null)),
  check (receipt_path is null or receipt_path like workspace_id::text || '/%')
);
create index items_ws on public.items(workspace_id, sell_date desc);
create index items_by on public.items(created_by);
create table public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 120),
  email text not null check (length(email) between 6 and 254),
  contract_ref text not null check (length(contract_ref) between 2 and 200),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);

create table public.scans (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  month date not null,
  n integer not null default 0,
  primary key (workspace_id, month)
);

alter table public.scans enable row level security;
alter table public.workspaces enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.subscriptions enable row level security;
alter table public.items enable row level security;
alter table public.withdrawals enable row level security;
revoke all on all tables in schema public from anon, authenticated;
grant select on public.workspaces, public.members, public.subscriptions, public.items to authenticated;
grant update (name, kind) on public.workspaces to authenticated;
grant insert (id, workspace_id, name, platform, status, buy_price, buy_date, sell_price, sell_date, costs, proof, receipt_path, note),
  update (name, platform, status, buy_price, buy_date, sell_price, sell_date, costs, proof, receipt_path, note),
  delete on public.items to authenticated;
grant all on all tables in schema public to service_role;

create schema private;
grant usage on schema private to authenticated;

create function private.is_member(w uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where workspace_id = w and user_id = (select auth.uid()));
$$;
create function private.is_owner(w uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspaces where id = w and owner_id = (select auth.uid()));
$$;
-- Élő csomag: 'biz', 'own' vagy null. Próbaidőben minden funkció használható.
create function private.active_plan(w uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when plan = 'biz' then 'biz' else 'own' end from public.subscriptions
      where workspace_id = w and status in ('active','trialing','past_due') and current_period_end + interval '3 days' > now()),
    (select 'biz' from public.workspaces where id = w and trial_ends_at > now()));
$$;
-- A tulajdonos magán csomaggal, a további tagok csak vállalkozói csomaggal írhatnak.
create function private.can_write(w uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member(w) and case private.active_plan(w)
    when 'biz' then true when 'own' then private.is_owner(w) else false end;
$$;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

create policy ws_read on public.workspaces for select to authenticated using (private.is_member(id));
create policy ws_edit on public.workspaces for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy mem_read on public.members for select to authenticated using (private.is_member(workspace_id));
create policy sub_read on public.subscriptions for select to authenticated using (private.is_member(workspace_id));
create policy it_read on public.items for select to authenticated using (private.is_member(workspace_id));
create policy it_add on public.items for insert to authenticated with check (private.can_write(workspace_id));
create policy it_edit on public.items for update to authenticated using (private.can_write(workspace_id)) with check (private.can_write(workspace_id));
create policy it_del on public.items for delete to authenticated using (private.can_write(workspace_id));

create function public.create_workspace(p_name text, p_kind text) returns uuid language plpgsql security definer set search_path = '' as $$
declare w uuid; u uuid := auth.uid();
begin
  if u is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select id into w from public.workspaces where owner_id = u;
  if w is not null then return w; end if;
  insert into public.workspaces(owner_id, name, kind) values (u, btrim(p_name), p_kind) returning id into w;
  insert into public.members(workspace_id, user_id, role, label) values (w, u, 'owner', 'Tulajdonos');
  return w;
end $$;
create function public.create_invite(p_workspace uuid) returns text language plpgsql security definer set search_path = '' as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_owner(p_workspace) or private.active_plan(p_workspace) is distinct from 'biz' then
    raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.invites where workspace_id = p_workspace;
  insert into public.invites(token_hash, workspace_id) values (encode(sha256(t::bytea), 'hex'), p_workspace);
  return t;
end $$;
create function public.accept_invite(p_token text, p_label text) returns uuid language plpgsql security definer set search_path = '' as $$
declare w uuid; u uuid := auth.uid();
begin
  if u is null then raise exception 'not signed in' using errcode = '28000'; end if;
  delete from public.invites where token_hash = encode(sha256(p_token::bytea), 'hex') and expires_at > now() returning workspace_id into w;
  if w is null then raise exception 'invalid invite' using errcode = '22023'; end if;
  if private.active_plan(w) is distinct from 'biz' then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.members(workspace_id, user_id, label) values (w, u, left(coalesce(btrim(p_label), ''), 80)) on conflict do nothing;
  return w;
end $$;
create function public.remove_member(p_workspace uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_owner(p_workspace) or p_user = (select auth.uid())) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.members where workspace_id = p_workspace and user_id = p_user and role <> 'owner';
end $$;
create function public.my_plan(p_workspace uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when private.is_member(p_workspace) then private.active_plan(p_workspace) end;
$$;
-- Elállás belépés nélkül is.
create function public.request_withdrawal(p_name text, p_email text, p_ref text) returns json language plpgsql security definer set search_path = '' as $$
declare r public.withdrawals;
begin
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s.]{2,}$' then raise exception 'invalid email' using errcode = '22023'; end if;
  if (select count(*) from public.withdrawals where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too many requests' using errcode = '54000'; end if;
  insert into public.withdrawals(name, email, contract_ref) values (btrim(p_name), lower(btrim(p_email)), btrim(p_ref)) returning * into r;
  return json_build_object('id', r.id, 'at', r.created_at);
end $$;
-- Képről rögzítés havi kerete: próba 10, magán 20, vállalkozás 200. Csak a scan függvény hívja (service_role).
create function public.take_scan(p_workspace uuid, p_user uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare plan text := private.active_plan(p_workspace); lim integer; used integer;
begin
  if plan is null or not exists (select 1 from public.members where workspace_id = p_workspace and user_id = p_user and (plan = 'biz' or role = 'owner')) then
    raise exception 'not allowed' using errcode = '42501'; end if;
  lim := case when not exists (select 1 from public.subscriptions where workspace_id = p_workspace and status in ('active','trialing','past_due')) then 10 when plan = 'biz' then 200 else 20 end;
  insert into public.scans(workspace_id, month, n) values (p_workspace, date_trunc('month', now() at time zone 'Europe/Budapest')::date, 1)
  on conflict (workspace_id, month) do update set n = public.scans.n + 1 where public.scans.n < lim returning n into used;
  return case when used is null then -1 else lim - used end;
end $$;
create function public.refund_scan(p_workspace uuid) returns void language sql security definer set search_path = '' as $$
  update public.scans set n = n - 1 where workspace_id = p_workspace and month = date_trunc('month', now() at time zone 'Europe/Budapest')::date and n > 0;
$$;
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.take_scan(uuid,uuid), public.refund_scan(uuid) to service_role;
grant execute on function public.create_workspace(text,text), public.create_invite(uuid), public.accept_invite(text,text),
  public.remove_member(uuid,uuid), public.my_plan(uuid) to authenticated;
grant execute on function public.request_withdrawal(text,text,text) to anon, authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg','image/png','image/webp']);
create function private.folder(n text) returns uuid language sql immutable set search_path = '' as $$
  select case when split_part(n, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(n, '/', 1)::uuid end;
$$;
revoke all on function private.folder(text) from public, anon;
grant execute on function private.folder(text) to authenticated;
create policy rc_read on storage.objects for select to authenticated using (bucket_id = 'receipts' and private.is_member(private.folder(name)));
create policy rc_add on storage.objects for insert to authenticated with check (bucket_id = 'receipts' and private.can_write(private.folder(name)));
create policy rc_del on storage.objects for delete to authenticated using (bucket_id = 'receipts' and private.can_write(private.folder(name)));
