-- Connector, slice 2a: a member's link, and a log of what each link was used for
-- (docs/superpowers/specs/2026-12-27-spector-connector-design.md, "Roadmap after slice 1").
--
-- A member's link acts as that person in one firm, so it names the firm. No member link was issued before this
-- file (slice 1 made demo links only), so the new rule holds for every row already there.
--
-- `connector_calls` says which tool a link called, when, and whether it answered: never the draft, a matter's
-- name or any text a tool was sent or gave back. Server-only, like the link tables.

alter table public.connector_links
  add column firm_id uuid references public.workspaces (id) on delete cascade,
  add constraint connector_links_member_firm check ((kind = 'demo' and firm_id is null) or (kind = 'member' and firm_id is not null));

create index connector_links_firm_idx on public.connector_links (firm_id) where firm_id is not null;

create table public.connector_calls (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.connector_links (id) on delete cascade,
  tool text not null check (tool ~ '^[a-z_]{1,64}$'),
  ok boolean not null,
  called_at timestamptz not null default now()
);

create index connector_calls_link_idx on public.connector_calls (link_id, called_at desc);

alter table public.connector_calls enable row level security;
revoke all on table public.connector_calls from anon, authenticated;
