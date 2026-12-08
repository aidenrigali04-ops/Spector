/**
 * The owner's commands for the hosted firm database. Run from a terminal with the environment set (never a web
 * route). They print ids and pass or fail only, never a URL, key or email.
 *
 *   pnpm --filter @spector/db owner create-firm --name "<firm name>" --owner <email>
 *   pnpm --filter @spector/db owner add-member --firm <firm id> --email <email> --role admin|attorney|paralegal|staff
 *   pnpm --filter @spector/db owner spend-create --cap <dollars>      needs SPEND_RESET_CONFIRMED=yes
 *   pnpm --filter @spector/db owner spend-set-cap <dollars>           needs SPEND_CAP_CONFIRMED=yes
 *   pnpm --filter @spector/db owner spend-status
 *
 * Needs SPECTOR_DATABASE_URL (the firm database). create-firm and add-member also need NEXT_PUBLIC_SUPABASE_URL and
 * SUPABASE_SECRET_KEY to make the person's sign-in account when they have none (Supabase Auth's admin API).
 */
import { createClient } from "@supabase/supabase-js";
import { openHostedDb } from "../src/hosted";
import type { SpectorDb } from "../src/types";
import { addableRole, addMember, createFirm, dollars, normalEmail, spendLedgerOn, userIdFor, type CreateAuthUser } from "./owner-lib";

const env = process.env;
const [command, ...args] = process.argv.slice(2);
const valueOf = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

function need(name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`${name} is not set.`);
  return v;
}

/**
 * Makes a confirmed sign-in account with Supabase Auth's admin API, with no password. No email is sent; the person
 * sets a password at /sign-in/password (an emailed code), then signs in with it and a code.
 */
const createAuthUser: CreateAuthUser = async (email) => {
  const admin = createClient(need("NEXT_PUBLIC_SUPABASE_URL"), need("SUPABASE_SECRET_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) throw new Error(`The sign-in account could not be made (${error?.status ?? "no user"}).`);
  return data.user.id;
};

async function run(db: SpectorDb): Promise<void> {
  if (command === "create-firm") {
    const email = normalEmail(valueOf("--owner"));
    const { userId, created } = await userIdFor(db, email, createAuthUser);
    const firmId = await createFirm(db, valueOf("--name") ?? "", userId);
    console.log(`PASS firm ${firmId} created; owner ${userId}${created ? " (new account)" : ""}`);
    return;
  }
  if (command === "add-member") {
    const firmId = valueOf("--firm")?.trim() ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(firmId)) throw new Error("Give the firm's id: --firm <id>.");
    const role = addableRole(valueOf("--role"));
    const { userId, created } = await userIdFor(db, normalEmail(valueOf("--email")), createAuthUser);
    await addMember(db, firmId, userId, role);
    console.log(`PASS member ${userId} added to firm ${firmId} as ${role}${created ? " (new account)" : ""}`);
    return;
  }
  const ledger = spendLedgerOn(db, env);
  if (command === "spend-create") {
    if (env.SPEND_RESET_CONFIRMED !== "yes") throw new Error("Refusing to create the spend ledger: set SPEND_RESET_CONFIRMED=yes (the owner's call only).");
    if ((await ledger.status()).initialized) throw new Error("The spend ledger already exists. Change its cap with spend-set-cap.");
    await ledger.reset(env, { capUsd: dollars(valueOf("--cap")) });
    console.log(`PASS spend ledger ${ledger.scope} created; stored cap $${(await ledger.status()).storedCapUsd?.toFixed(2)}`);
    return;
  }
  if (command === "spend-set-cap") {
    if (env.SPEND_CAP_CONFIRMED !== "yes") throw new Error("Refusing to change the stored cap: set SPEND_CAP_CONFIRMED=yes (the owner's call only).");
    await ledger.setCap(dollars(args[0]), env);
    console.log(`PASS stored cap is now $${(await ledger.status()).storedCapUsd?.toFixed(2)}`);
    return;
  }
  if (command === "spend-status") {
    const s = await ledger.status();
    const usd = (n: number | null) => (n === null ? "not set" : `$${n.toFixed(2)}`);
    console.log(
      `${s.initialized && s.capUsd !== null ? "PASS" : "FAIL"} ledger ${ledger.scope}: ${s.initialized ? "exists" : "does not exist"}; ` +
        `stored cap ${usd(s.storedCapUsd)}, effective cap ${usd(s.capUsd)} (SPECTOR_SPEND_CAP_USD ${usd(s.envCapUsd)}), ` +
        `spent ${usd(s.spentUsd)}, reserved ${usd(s.reservedUsd)}`,
    );
    return;
  }
  throw new Error("Commands: create-firm, add-member, spend-create, spend-set-cap, spend-status.");
}

const db = openHostedDb(need("SPECTOR_DATABASE_URL"), { max: 1 });
try {
  await run(db);
} catch (err) {
  // The message only: a driver error can carry connection details.
  console.error(`FAIL ${err instanceof Error && !/postgres(ql)?:\/\//i.test(err.message) ? err.message : "the command failed"}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
