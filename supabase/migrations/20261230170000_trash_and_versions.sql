-- Módosítási idő (felülírás észlelése), 30 napos lomtár, törlés lejárt előfizetéssel is.
-- Meglévő sort nem töröl és nem ír át. A live: true bekapcsolása ELŐTT kell lefuttatni.
alter table public.items add column updated_at timestamptz not null default now(), add column deleted_at timestamptz;

create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
revoke all on function private.touch() from public, anon, authenticated;
create trigger items_touch before update on public.items for each row execute function private.touch();

-- Lomtárba tétel és visszahozás. A tulajdonos lejárt előfizetéssel is törölhet, visszahozni csak írási joggal lehet.
create function public.set_trashed(p_id uuid, p_on boolean) returns boolean language plpgsql security definer set search_path = '' as $$
declare w uuid;
begin
  select workspace_id into w from public.items where id = p_id;
  if w is null or not coalesce(private.can_write(w) or (p_on and private.is_owner(w)), false) then return false; end if;
  update public.items set deleted_at = case when p_on then now() end where id = p_id and (deleted_at is null) = p_on;
  return true;
end $$;
revoke all on function public.set_trashed(uuid, boolean) from public, anon;
grant execute on function public.set_trashed(uuid, boolean) to authenticated;

-- Végleg törölni csak a tulajdonos tud, és csak a lomtárból.
drop policy it_del on public.items;
create policy it_del on public.items for delete to authenticated using (deleted_at is not null and private.is_owner(workspace_id));
drop policy rc_del on storage.objects;
create policy rc_del on storage.objects for delete to authenticated using (bucket_id = 'receipts' and (private.can_write(private.folder(name)) or private.is_owner(private.folder(name))));
