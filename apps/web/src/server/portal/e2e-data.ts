import "server-only";
import { SEED, type SpectorDb } from "@spector/db";
import { z } from "zod";
import { localDbFromEnv } from "@/lib/local-db";
import { e2eRequestAllowed } from "@/server/docs/e2e-data";
import { call } from "../sql";

/*
 * Test data for the client portal's browser tests, behind Docs' gate: a 404 anywhere but the local test server's
 * database. Each step is taken as someone at the seeded firm, by the same functions their screens use. Only `runOut`
 * and `noMeetings` are things nobody can do: the first puts the last day of a link, or of something asked for, in the past.
 */

const some = z.string().min(1).max(5000);
const by = z.enum(["dana", "sam", "priya"]).default("dana");
const day = z.iso.date();

export const portalE2eOp = z.discriminatedUnion("op", [
  /** Publishes the firm's brand, unless it is already: its address. */
  z.object({ op: z.literal("open") }),
  /** A link that signs someone at a client in. */
  z.object({ op: z.literal("invite"), client: some, name: some, email: z.email(), by }),
  /** Asks someone who has the portal for a document: where to send them. */
  z.object({ op: z.literal("ask"), matter: some, email: z.email(), what: some, example: some, from: day, to: day, until: day, by }),
  /** What a client is told about a matter, or a draft of it. */
  z.object({ op: z.literal("update"), matter: some, channel: z.enum(["portal", "email"]), status: z.enum(["draft", "sent"]), body: some, by }),
  /** A note only the firm reads. */
  z.object({ op: z.literal("note"), matter: some, body: some, by }),
  /** Whether a matter's engagement is signed: the firm acts for the client from then. */
  z.object({ op: z.literal("engaged"), matter: some, signed: z.boolean() }),
  z.object({ op: z.literal("runOut"), path: some }),
  /** Everyone's access at a client, turned off. */
  z.object({ op: z.literal("turnOff"), client: some, by }),
  /** The meetings shared with a client and the recaps they were sent, gone: a sent recap stays, in the product. */
  z.object({ op: z.literal("noMeetings"), client: some }),
]);
type Op = z.infer<typeof portalE2eOp>;

export async function runPortalE2eOp(db: SpectorDb, op: Op): Promise<unknown> {
  const { firmId, people } = SEED;
  const server = (sql: string, params: unknown[]) => db.asServer((q) => q.query<Record<string, string>>(sql, params));
  const only = async (sql: string, params: unknown[]) => {
    const found = (await server(sql, params)).rows;
    if (found.length !== 1) throw new Error(`Expected one row for ${params.slice(1).join(", ")}, found ${found.length}.`);
    return found[0]!;
  };
  const matterOf = (number: string) => only("select id, client_id from public.matters where workspace_id = $1 and number = $2 and deleted_at is null", [firmId, number]);
  switch (op.op) {
    case "open": {
      await server(
        `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
         select $1, 'published', '#2457f5', 'inter', 'marrow-lisle', w.name, $2 from public.workspaces w
         where w.id = $1 and not exists (select 1 from public.brand_kits k where k.workspace_id = $1 and k.stage = 'published')`,
        [firmId, people.dana],
      );
      return (await only("select portal_address from public.brand_kits where workspace_id = $1 and stage = 'published'", [firmId])).portal_address;
    }
    case "invite": {
      const client = await only("select id from public.clients where workspace_id = $1 and name = $2 and deleted_at is null", [firmId, op.client]);
      const l = await db.asMember(people[op.by], (q) => call<{ address: string; token: string }>(q, "public.portal_invite($1, $2, $3)", [client.id, op.name, op.email]));
      return `/portal/${l.address}/join/${l.token}`;
    }
    case "ask": {
      const matter = await matterOf(op.matter);
      const access = await only("select id from public.portal_access where client_id = $1 and email = $2 and revoked_at is null", [matter.client_id, op.email]);
      const asked = { wants: "file", what: op.what, example: op.example, from: op.from, to: op.to, until: op.until };
      const r = await db.asMember(people[op.by], (q) =>
        call<{ address: string; token: string | null; request: string }>(q, "public.portal_ask($1, null, $2, $3)", [matter.id, access.id, JSON.stringify(asked)]),
      );
      return { request: `/portal/${r.address}/requests/${r.request}`, link: r.token ? `/portal/${r.address}/join/${r.token}?to=${r.request}` : null };
    }
    case "update": {
      const matter = await matterOf(op.matter);
      await db.asMember(people[op.by], (q) =>
        q.query("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, $4, $5, $6)", [
          firmId,
          matter.client_id,
          matter.id,
          op.channel,
          op.body,
          op.status,
        ]),
      );
      return null;
    }
    case "note": {
      const matter = await matterOf(op.matter);
      await db.asMember(people[op.by], (q) =>
        q.query("insert into public.activities (workspace_id, kind, client_id, matter_id, body) values ($1, 'note', $2, $3, $4)", [firmId, matter.client_id, matter.id, op.body]),
      );
      return null;
    }
    case "engaged": {
      const matter = await matterOf(op.matter);
      await server("update public.matters set engagement_status = $2::public.engagement_status where id = $1", [matter.id, op.signed ? "signed" : "not_sent"]);
      return null;
    }
    case "runOut": {
      const [, kind, key] = /\/(join|requests)\/([0-9a-f-]+)/.exec(op.path) ?? [];
      const past = "now() - interval '1 minute'";
      const r =
        kind === "join"
          ? await server(`update public.portal_links set expires_at = ${past} where token_hash = private.agreement_token_hash($1) returning id`, [key])
          : await server(`update public.portal_requests set open_until = ${past} where id = $1 returning id`, [key]);
      if (r.rows.length !== 1) throw new Error("Nothing there to run out.");
      return null;
    }
    case "turnOff": {
      const client = await only("select id from public.clients where workspace_id = $1 and name = $2 and deleted_at is null", [firmId, op.client]);
      const given = await server("select id from public.portal_access where client_id = $1 and revoked_at is null", [client.id]);
      for (const { id } of given.rows) await db.asMember(people[op.by], (q) => q.query("select public.portal_turn_off($1)", [id]));
      return null;
    }
    case "noMeetings": {
      const client = await only("select id from public.clients where workspace_id = $1 and name = $2 and deleted_at is null", [firmId, op.client]);
      await server("delete from public.client_updates u using public.meeting_recaps r where r.update_id = u.id and u.client_id = $1", [client.id]);
      await server("update public.meeting_shares h set ended_at = now() from public.meeting_sessions s where s.id = h.meeting_id and s.client_id = $1 and h.ended_at is null", [client.id]);
      return null;
    }
  }
}

export async function handlePortalE2e(request: Request): Promise<Response> {
  if (!e2eRequestAllowed(process.env, request.headers)) return new Response(null, { status: 404 });
  const op = portalE2eOp.safeParse(await request.json().catch(() => null));
  if (!op.success) return Response.json({ error: "bad_request" }, { status: 400 });
  // The local database only: this route can never reach a hosted one, even if its gate changed.
  const db = await localDbFromEnv(process.env);
  if (!db) return new Response(null, { status: 404 });
  try {
    return Response.json({ result: await runPortalE2eOp(db, op.data) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[spector] A portal test-data request failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
