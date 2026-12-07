-- The shell's firm roles on top of the applied ones (20261206100000_firm_roles added attorney, paralegal and
-- staff, and kept 'member', which the app reads as staff). Billing is the one role the shell adds.
alter type public.member_role add value if not exists 'billing';
