-- Firm roles (Product Development Plan: Access control). A firm role decides what someone can do;
-- matter access, which arrives in Phase 1, decides which clients they can see.
--
--   owner      everything, including billing, security settings and closing the account
--   admin      members, roles, brand kit, templates and settings
--   attorney   opens matters, runs intake, approves documents, signatures and invoices
--   paralegal  drafts and prepares inside assigned matters; sending needs an attorney's approval
--   staff      the same as a paralegal, for legal assistants and other staff
--   billing    time, invoices, payments and trust views
--
-- The old catch-all 'member' becomes 'attorney'. Enum values are stored by identity, so existing rows
-- and the column default follow the rename. Client guests get their own role with the portal.
-- The new values are added here and first used in the next migration, because Postgres only allows
-- a new enum value to be used once the transaction that added it has committed.

alter type public.member_role rename value 'member' to 'attorney';
alter type public.member_role add value if not exists 'paralegal';
alter type public.member_role add value if not exists 'staff';
alter type public.member_role add value if not exists 'billing';
