import { migratedSnapshot } from "./harness";

/** The saved copy of the migrated database (harness.ts), made once per set of migrations. Not on a real Postgres. */
export default async function setup(): Promise<void> {
  if (process.env.SPECTOR_TEST_DATABASE_URL?.trim() || process.env.SPECTOR_TEST_DB_SNAPSHOT === "off") return;
  await migratedSnapshot();
}
