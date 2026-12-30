-- a: tulajdonos, b: tag, c: idegen
create temp table t(k text primary key, v text); grant all on t to authenticated;
insert into auth.users values ('00000000-0000-4000-8000-00000000000a'), ('00000000-0000-4000-8000-00000000000b'), ('00000000-0000-4000-8000-00000000000c');
create function pg_temp.act(u text) returns void language sql as $$ select set_config('test.uid', '00000000-0000-4000-8000-00000000000' || u, false) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'HIBA: %', m; end if; end $$;
set role authenticated;
do $$ declare w uuid; i uuid; j uuid; s timestamptz; n int; tok text; begin
  perform pg_temp.act('a'); w := public.create_workspace('Napló', 'biz'); tok := public.create_invite(w);
  insert into public.items(workspace_id, name, status) values (w, 'Kabát', 'stock') returning id, updated_at into i, s;
  insert into public.items(workspace_id, name, status) values (w, 'Cipő', 'stock') returning id into j;
  insert into storage.objects(bucket_id, name) values ('receipts', w || '/x.jpg');
  update public.items set note = 'új' where id = i and updated_at = s; get diagnostics n = row_count; perform pg_temp.ok(n = 1, 'friss változat menthető');
  update public.items set note = 'régi' where id = i and updated_at = s; get diagnostics n = row_count; perform pg_temp.ok(n = 0, 'elavult változat nem ír felül');
  begin update public.items set deleted_at = now() where id = i; perform pg_temp.ok(false, 'deleted_at közvetlenül írható'); exception when insufficient_privilege then null; end;
  delete from public.items where id = i; get diagnostics n = row_count; perform pg_temp.ok(n = 0, 'csak a lomtárból lehet véglegesen törölni');

  perform pg_temp.act('b'); perform public.accept_invite(tok, 'b');
  perform pg_temp.ok(public.set_trashed(j, true), 'tag lomtárba tehet');
  delete from public.items where id = j; get diagnostics n = row_count; perform pg_temp.ok(n = 0, 'tag nem törölhet véglegesen');
  perform pg_temp.ok(public.set_trashed(j, false), 'tag visszahozhat');

  perform pg_temp.act('c');
  perform pg_temp.ok(not public.set_trashed(i, true), 'idegen nem törölhet'); select count(*) into n from public.items; perform pg_temp.ok(n = 0, 'idegen nem lát tételt');
  delete from storage.objects; get diagnostics n = row_count; perform pg_temp.ok(n = 0, 'idegen nem törölhet képet');
  insert into t values ('w', w), ('i', i), ('j', j);
end $$;
reset role; update public.workspaces set trial_ends_at = now() - interval '1 day'; set role authenticated;
do $$ declare w uuid := (select v from t where k = 'w'); i uuid := (select v from t where k = 'i'); j uuid := (select v from t where k = 'j'); n int; begin
  perform pg_temp.act('b'); perform pg_temp.ok(not public.set_trashed(j, true), 'tag lejárat után nem törölhet');
  delete from storage.objects; get diagnostics n = row_count; perform pg_temp.ok(n = 0, 'tag lejárat után képet sem');
  perform pg_temp.act('a');
  update public.items set note = 'x' where id = i; get diagnostics n = row_count; perform pg_temp.ok(n = 0, 'lejárat után nincs szerkesztés');
  perform pg_temp.ok(public.set_trashed(i, true), 'tulajdonos lejárat után is törölhet'); perform pg_temp.ok(not public.set_trashed(i, false), 'visszahozni nem tud');
  delete from public.items where id = i; get diagnostics n = row_count; perform pg_temp.ok(n = 1, 'végleges törlés a lomtárból');
  delete from storage.objects where name = w || '/x.jpg'; get diagnostics n = row_count; perform pg_temp.ok(n = 1, 'tulajdonos lejárat után képet is törölhet');
end $$;
set role anon;
do $$ begin begin perform public.set_trashed(gen_random_uuid(), true); raise exception 'HIBA: belépés nélkül hívható'; exception when insufficient_privilege then null; end; end $$;
reset role;
