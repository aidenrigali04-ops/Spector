-- What the migrations themselves insert (starter templates, settings rows), copied aside once into `spector_test_seed`.
-- The database tests on real Postgres put these rows back after each reset (packages/db/test/harness.ts). CI runs this
-- straight after the migrations, before anything else writes; the harness runs it too, and it does nothing twice.
do $$
declare
  t record;
  has boolean;
begin
  if to_regnamespace('spector_test_seed') is not null then return; end if;
  create schema spector_test_seed;
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'private') loop
    execute format('select exists (select 1 from %I.%I)', t.schemaname, t.tablename) into has;
    if has then
      execute format('create table spector_test_seed.%I as select * from %I.%I', t.schemaname || '__' || t.tablename, t.schemaname, t.tablename);
    end if;
  end loop;
end $$;
