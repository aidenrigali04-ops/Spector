-- Checks kept in the firm database (foundation skeleton, F6).
--
-- A check is a `verification_runs` row keyed by its workflow run id (`run_ref`). Its states map:
-- running <-> running, finished <-> completed, stopped <-> stopped, not finished <-> failed (a run that went
-- missing is failed with no completed_at). `stopped` is new: a person stopped the check, which is not a failure.
-- No new table: the row-level security on verification_runs (clients_matters, walled_ids_fail_like_missing)
-- already decides who reads, files and deletes a check.
alter type public.run_status add value if not exists 'stopped';

-- History lists a member's checks newest first; retention scans by start time.
create index if not exists verification_runs_run_ref_started_idx on public.verification_runs (started_at desc) where run_ref is not null;
