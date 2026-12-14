import "server-only";
import { memberOf, recordSession, type SpectorDb } from "@spector/db";
import { NextResponse } from "next/server";
import { z } from "zod";
import { localDataDir, localDbFromEnv } from "@/lib/local-db";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, SESSION_MAX_AGE_SECONDS, sessionSecret, signSession } from "@/lib/session";
import { e2eRequestAllowed } from "@/server/docs/e2e-data";

/*
 * Test data for the acceptance list's browser tests (apps/web/e2e/acceptance-*.spec.ts), and nothing else. They run
 * on main's local mode, whose database lives inside the dev server, so the tests ask the server to plant the seeded
 * book of business (Hale & Ortiz LLP: 150 clients with their matters, people, activity and tasks; and Northgate Law
 * PLLC on its first day), to sign a seeded person in, and to read what a test works out its expectations from.
 * It has Docs' gate (`e2eRequestAllowed`): local mode, a server Playwright started, this computer, JSON only, never
 * another site. Anywhere else the route is a plain 404.
 */

/** A request the route will not run: answered as a 400, never as a failure. */
class Refused extends Error {}

const FIRMS = ["Hale & Ortiz LLP", "Northgate Law PLLC"] as const;
const firm = z.enum(FIRMS).default("Hale & Ortiz LLP");
const email = z.string().email();

export const crmE2eOp = z.discriminatedUnion("op", [
  /** Hale & Ortiz and Northgate, once: seeding again adds nothing. */
  z.object({ op: z.literal("seed") }),
  /** A session for a seeded person at their firm, as a cookie on the answer. */
  z.object({ op: z.literal("signIn"), email }),
  z.object({ op: z.literal("memberId"), email }),
  /** Every row of an index view at a firm (Hale & Ortiz unless named), past its walls. */
  z.object({ op: z.literal("indexRows"), view: z.enum(["client_index", "person_index", "matter_index"]), firm }),
  /** The one live client with this name at a firm. */
  z.object({ op: z.literal("clientId"), name: z.string().min(1), firm }),
]);
export type CrmE2eOp = z.infer<typeof crmE2eOp>;

async function firmId(db: SpectorDb, name: (typeof FIRMS)[number]): Promise<string> {
  const r = await db.asServer((q) => q.query<{ id: string }>("select id from public.workspaces where name = $1", [name]));
  if (!r.rows[0]) throw new Refused(`${name} isn't planted: seed first.`);
  return r.rows[0].id;
}

async function userId(db: SpectorDb, address: string): Promise<string> {
  const r = await db.asServer((q) => q.query<{ id: string }>("select id from auth.users where email = $1", [address]));
  if (!r.rows[0]) throw new Refused(`${address} isn't in the local database.`);
  return r.rows[0].id;
}

/** Runs one operation. A session comes back as `session`, for the route to set as the cookie. */
export async function runCrmE2eOp(db: SpectorDb, op: CrmE2eOp): Promise<{ result: unknown; session?: string }> {
  switch (op.op) {
    case "seed": {
      // Only this route loads the seed: an everyday server never pulls the generator in.
      const { localAccounts, seedFirms } = await import("@spector/db/seed");
      const { firmId: planted, secondFirmId, added } = await seedFirms(db, localAccounts(db));
      return { result: { firmId: planted, secondFirmId, added } };
    }
    case "signIn": {
      const uid = await userId(db, op.email);
      const firms = await db.asServer((q) =>
        q.query<{ workspace_id: string }>(
          // A firm, not the personal workspace every account also has.
          `select m.workspace_id from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
           where m.user_id = $1 order by m.created_at limit 1`,
          [uid],
        ),
      );
      const fid = firms.rows[0]?.workspace_id;
      const member = fid ? await memberOf(db, uid, fid) : null;
      if (!member) throw new Refused(`${op.email} isn't at a firm.`);
      await recordSession(db, member, "signed_in");
      const now = Math.floor(Date.now() / 1000);
      const env = process.env;
      const session = signSession({ uid: member.userId, fid: member.firmId, iat: now, exp: now + SESSION_MAX_AGE_SECONDS }, sessionSecret(env, localDataDir(env)));
      return { result: { userId: member.userId, firmId: member.firmId }, session };
    }
    case "memberId":
      return { result: await userId(db, op.email) };
    case "indexRows": {
      const fid = await firmId(db, op.firm);
      // The view is one of three names the schema allows, never text from the request.
      const r = await db.asServer((q) => q.query(`select * from public.${op.view} where workspace_id = $1`, [fid]));
      return { result: r.rows };
    }
    case "clientId": {
      const fid = await firmId(db, op.firm);
      const r = await db.asServer((q) =>
        q.query<{ id: string }>("select id from public.clients where workspace_id = $1 and name = $2 and deleted_at is null", [fid, op.name]),
      );
      if (r.rows.length !== 1) throw new Refused(`Expected one client named ${op.name}, found ${r.rows.length}.`);
      return { result: r.rows[0]!.id };
    }
  }
}

export async function handleCrmE2eRequest(request: Request): Promise<Response> {
  if (!e2eRequestAllowed(process.env, request.headers)) return new Response(null, { status: 404 });
  const parsed = crmE2eOp.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  // The local database only: this route can never reach a hosted one, even if its gate changed.
  const db = await localDbFromEnv(process.env);
  if (!db) return new Response(null, { status: 404 });
  try {
    const { result, session } = await runCrmE2eOp(db, parsed.data);
    const res = NextResponse.json({ result }, { headers: { "Cache-Control": "no-store" } });
    if (session) res.cookies.set(SESSION_COOKIE, session, SESSION_COOKIE_OPTIONS);
    return res;
  } catch (err) {
    if (err instanceof Refused) return Response.json({ error: err.message }, { status: 400 });
    console.error("[spector] A Clients test-data request failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
