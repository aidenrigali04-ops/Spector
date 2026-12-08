/**
 * Seeds the local Supabase stack with Hale & Ortiz LLP (five people, 150 clients) and Northgate Law PLLC (one
 * owner, no clients). See seed/seed.ts.
 *
 *   pnpm db:reset && pnpm db:seed
 *
 * Reads SPECTOR_DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from apps/web/.env.local
 * (`supabase status -o env` shows the stack's values). It refuses anything but this computer: it makes sign-in
 * accounts with the server's key. Running it again adds only what is missing.
 */
import { createClient } from "@supabase/supabase-js";
import { databaseTarget } from "../src/connection-url";
import { openHostedDb } from "../src/hosted";
import { emailOf, PEOPLE, SECOND_FIRM, seedFirms, type AccountMaker } from "../seed/seed";
import { seedDocs } from "../seed/seed-docs";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v)
    throw new Error(
      `${name} is not set. Add the local stack's value to apps/web/.env.local (\`supabase status -o env\`).`,
    );
  return v;
}

function localOnly(): { databaseUrl: string; authUrl: string; key: string } {
  const databaseUrl = need("SPECTOR_DATABASE_URL");
  const authUrl = need("NEXT_PUBLIC_SUPABASE_URL");
  if (!databaseTarget(databaseUrl).local)
    throw new Error(
      "The seed only runs against the local stack: SPECTOR_DATABASE_URL is not on this computer.",
    );
  if (!LOCAL_HOSTS.has(new URL(authUrl).hostname)) {
    throw new Error(
      "The seed only runs against the local stack: NEXT_PUBLIC_SUPABASE_URL is not on this computer.",
    );
  }
  return { databaseUrl, authUrl, key: need("SUPABASE_SECRET_KEY") };
}

/** Accounts through Supabase Auth's admin API, so the people can sign in with an emailed code. */
function authAccounts(authUrl: string, key: string): AccountMaker {
  const admin = createClient(authUrl, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let known: Map<string, string> | null = null;
  return async ({ email, name, title }) => {
    if (!known) {
      known = new Map();
      for (let page = 1; ; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error)
          throw new Error(
            `Could not list the sign-in accounts (${error.status ?? error.message}).`,
          );
        for (const u of data.users) if (u.email) known.set(u.email.toLowerCase(), u.id);
        if (data.users.length < 1000) break;
      }
    }
    const found = known.get(email.toLowerCase());
    if (found) return { id: found, created: false };
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { display_name: name, title },
    });
    if (error || !data.user)
      throw new Error(
        `Could not make ${name}'s sign-in account (${error?.status ?? error?.message ?? "no user"}).`,
      );
    known.set(email.toLowerCase(), data.user.id);
    return { id: data.user.id, created: true };
  };
}

const { databaseUrl, authUrl, key } = (() => {
  try {
    return localOnly();
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
})();

const db = openHostedDb(databaseUrl, { max: 1 });
try {
  const result = await seedFirms(db, authAccounts(authUrl, key));
  if (result.added.length === 0) console.log("Nothing to add: both firms are already seeded.");
  else for (const line of result.added) console.log(`  added ${line}`);
  const docs = await seedDocs(db, result.firmId, result.people);
  if (docs.documents > 0) console.log(`  added ${docs.documents} documents to Hale & Ortiz`);
  for (const line of docs.skipped) console.log(`  skipped ${line}`);
  console.log(`
You can sign in as any of:
${(Object.keys(PEOPLE) as (keyof typeof PEOPLE)[]).map((k) => `  ${emailOf(k).padEnd(34)} ${PEOPLE[k].title}, ${PEOPLE[k].role}`).join("\n")}
  ${SECOND_FIRM.owner.email.padEnd(34)} ${SECOND_FIRM.owner.title}, owner of ${SECOND_FIRM.name} (no clients yet)
Seeded accounts have no password. Set one at http://localhost:3000/sign-in/password, then sign in at
http://localhost:3000/sign-in with the email, the password and the emailed code. Codes arrive in the stack's
local mailbox (Mailpit; supabase status shows its URL).
Clients are matched by name: a seeded client renamed in the app is added again on the next run.`);
} catch (err) {
  // The message only: a driver error can carry connection details.
  const message =
    err instanceof Error && !/postgres(ql)?:\/\//i.test(err.message)
      ? err.message
      : "the seed failed";
  console.error(`Could not seed: ${message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
