-- The signed-in and anonymous roles use select, insert, update and delete only; row-level security decides
-- the rows. Supabase's defaults also give them TRUNCATE (which ignores row-level security), REFERENCES and
-- TRIGGER, and on Postgres 17 MAINTAIN. Take those away from every public table, and from tables created
-- later by the role that runs migrations.

revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;

do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on all tables in schema public from anon, authenticated';
    execute 'alter default privileges in schema public revoke maintain on tables from anon, authenticated';
  end if;
end;
$$;
