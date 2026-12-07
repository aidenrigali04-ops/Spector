-- `matter_facts.workspace_id` and `matter_team.workspace_id` had no foreign key to `workspaces` (both are
-- copied from the row's matter by a trigger). Add one to each, deleting with the firm like every sibling
-- table, with the covering index the foreign-key advisor asks for. No row can break these keys today: the
-- triggers copy the firm from the matter, and a matter is deleted with its firm.

create index matter_facts_workspace_id_idx on public.matter_facts (workspace_id);
alter table public.matter_facts
  add constraint matter_facts_workspace_id_fkey foreign key (workspace_id) references public.workspaces (id) on delete cascade;

create index matter_team_workspace_id_idx on public.matter_team (workspace_id);
alter table public.matter_team
  add constraint matter_team_workspace_id_fkey foreign key (workspace_id) references public.workspaces (id) on delete cascade;
