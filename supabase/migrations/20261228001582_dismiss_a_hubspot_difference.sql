-- Integrations: the details that differ from HubSpot's (docs/phases/integrations.md, Slice 2).
--
-- A detail someone has changed in Spector stays theirs when HubSpot's changes, so the two can differ. Data quality lists
-- those, to take HubSpot's or keep Spector's. Keeping Spector's is a dismissal like the list's others
-- (20261224001200_data_quality.sql): kept with both values, so it comes back when either one changes.
alter table public.data_quality_dismissals drop constraint data_quality_dismissals_issue_check;
alter table public.data_quality_dismissals add constraint data_quality_dismissals_issue_check
  -- 'hubspot:<property>', by its name here: the firm's own is properties.<key>. The rest as they were.
  check (issue ~ '^(format:[a-z_]+|hubspot:(properties\.)?[a-z][a-z0-9_]{0,39}|roles|stale)$');
