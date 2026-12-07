-- The product is now called Specter (it was Spector). This renames the branded-model domain and its
-- columns to match. It is a new migration, not an edit to the foundation migration, because the
-- foundation has already run on the hosted project.

alter domain public.spector_model rename to specter_model;
alter domain public.specter_model rename constraint spector_model_check to specter_model_check;

alter table public.conversations rename column spector_model to specter_model;
alter table public.messages rename column spector_model to specter_model;
alter table public.verification_runs rename column spector_model to specter_model;
