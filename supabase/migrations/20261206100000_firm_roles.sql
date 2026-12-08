-- Firm roles and the stopped run status (foundation skeleton, F1).
--
-- Enum values only, alone in this file: Postgres cannot use a value added by `alter type … add value`
-- in the transaction that adds it, so the policies that use these roles come in later migrations.

alter type public.member_role add value if not exists 'attorney';
alter type public.member_role add value if not exists 'paralegal';
alter type public.member_role add value if not exists 'staff';

alter type public.run_status add value if not exists 'stopped';
