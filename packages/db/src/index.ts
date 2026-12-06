export type { FirmRole, Queryable, SpectorDb } from "./types";
export { FIRM_ROLE_LABELS } from "./types";
export { applyMigrations, SUPABASE_SHIM_PATH } from "./migrate";
export { openLocalDb, spectorDbOver, type LocalDb } from "./local";
export { isSeedPerson, SEED, SEED_PEOPLE, seedLocalFirm, type SeedPerson } from "./seed";
