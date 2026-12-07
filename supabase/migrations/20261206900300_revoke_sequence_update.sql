-- Sequences: Supabase's defaults give the signed-in and anonymous roles ALL, which includes UPDATE, so a
-- signed-in person could setval() the audit log's id sequence. Inserts need only USAGE (nextval), which
-- they keep, as they keep SELECT. Take UPDATE away on every public sequence, now and for sequences created
-- later by the role that runs migrations.

revoke update on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke update on sequences from anon, authenticated;
