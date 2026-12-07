-- Spector's own limits on sign-in attempts: the password, code and send steps, counted per client address and per
-- email, in fixed windows, shared by every server instance. Supabase Auth has its own limits, but it sees the
-- server's address unless the client's is forwarded, so these are the ones that stop one visitor from guessing or
-- from spending the whole site's allowance.
--
-- No personal data: a bucket names the step, what is counted ("ip" or "email") and an HMAC of the address or email
-- under the server's secret, never the value itself. Old windows are deleted as new ones are counted.
--
-- Access: only the server's own role touches this table. Row-level security is on with no policies, and every
-- privilege is taken from the signed-in and anonymous roles (as with the shared stores, 20261207300000).
create table public.auth_attempt_counts (
  bucket text not null check (bucket ~ '^(password|code|send):(ip|email):[0-9a-f]{64}$'),
  window_start timestamptz not null,
  attempts integer not null check (attempts >= 0),
  primary key (bucket, window_start)
);

create index auth_attempt_counts_window_idx on public.auth_attempt_counts (window_start);

alter table public.auth_attempt_counts enable row level security;

revoke all on table public.auth_attempt_counts from anon, authenticated;
