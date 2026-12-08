-- Checks kept in the firm database (foundation skeleton, F6).
--
-- A check is a `verification_runs` row keyed by its workflow run id (`run_ref`). Its states map:
-- running <-> running, finished <-> completed, stopped <-> stopped, not finished <-> failed (a run that went
-- missing is failed with no completed_at). `stopped` is new: a person stopped the check, which is not a failure.
-- No new table. Row-level security on verification_runs decides who reads a check; who may change, file or
-- delete one is decided by 20261206600000_check_writes_by_author (only the member who ran it). Comment only:
-- corrected in F6 fix round 1, no schema change.
alter type public.run_status add value if not exists 'stopped';

-- History lists a member's checks newest first; retention scans by start time.
create index if not exists verification_runs_run_ref_started_idx on public.verification_runs (started_at desc) where run_ref is not null;
