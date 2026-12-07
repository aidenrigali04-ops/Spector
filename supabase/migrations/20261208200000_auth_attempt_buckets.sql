-- More kinds of sign-in attempt bucket (review of the password sign-in, fix round 1). 20261208100000 allowed only
-- password, code and send, counted per address or per email. The fixes need:
--   - the password counted per email and address together ("email_ip"), so a stranger's wrong guesses lock out only
--     the stranger's address for that email, never the person;
--   - separate send budgets for the code after a correct password ("signin_send") and for set-or-reset requests
--     ("reset_send");
--   - wrong codes counted apart for the two flows ("signin_code"; "reset_code" since the last code was sent, and
--     "reset_code_day").
-- Still only hashed buckets: no email or address is stored. Row-level security and the revoked grants are unchanged.
alter table public.auth_attempt_counts drop constraint auth_attempt_counts_bucket_check;
alter table public.auth_attempt_counts
  add constraint auth_attempt_counts_bucket_check check (bucket ~ '^[a-z_]{1,24}:(ip|email|email_ip):[0-9a-f]{64}$');
