import "server-only";
import { bodyText, type DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { SEED } from "@spector/db";
import { z } from "zod";
import { localDbFromEnv } from "@/lib/local-db";
import { localSignInAllowed } from "@/lib/member";
import { row, rows } from "@/server/sql";

/*
 * Test data for Docs' browser tests (apps/web/e2e/docs-*.spec.ts), and nothing else. The local database lives
 * inside the dev server (PGlite takes one process), so the tests ask the server to plant what they need and to
 * report what it stored. It answers only in local mode (no SPECTOR_DATABASE_URL, never a production server,
 * never on Vercel) and only to this computer; anywhere else the route is a plain 404.
 */

type Env = Record<string, string | undefined>;

/**
 * True only in local mode, for a request addressed to this computer, on a server that Playwright started:
 * SPECTOR_E2E_DATA=1 is set by playwright.config.ts's web server and by nothing else (never in an .env file),
 * so an everyday `pnpm dev` doesn't serve this route at all.
 */
export const e2eDataOn = (env: Env, host: string | null) =>
  env.SPECTOR_E2E_DATA === "1" && localSignInAllowed(env, host);

const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True when an Origin header names this computer. */
function localOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    return LOCAL_NAMES.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

/**
 * Whether this request may use the route: the gate above, JSON only (a page cannot send it without a
 * preflight, which the route never answers), and not from another site. The tests' own requests come from
 * Node and carry no sec-fetch-site; a browser sends it, and "same-site" (another port or subdomain) only
 * passes from a local Origin. Anything else is a plain 404.
 */
export function e2eRequestAllowed(env: Env, headers: Headers): boolean {
  if (!e2eDataOn(env, headers.get("host"))) return false;
  const type = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return false;
  const site = headers.get("sec-fetch-site");
  if (site === "cross-site") return false;
  if (site === "same-site" && !localOrigin(headers.get("origin"))) return false;
  return true;
}

/** A request the route will not run: answered as a 400, never as a failure. */
class Refused extends Error {}

/** The seeded firm's own rows (sample documents, clients, matters) all have ids under this prefix. */
const SEEDED_ID = "5eed0000-";

const uuid = z.string().uuid();
const person = z.enum(["dana", "sam", "priya"]);
const content = z.record(z.string(), z.unknown());

export const e2eOp = z.discriminatedUnion("op", [
  /** A document, as `owner` (Dana unless given): on a matter by number, or on a client by name. */
  z.object({
    op: z.literal("create"),
    title: z.string(),
    matter: z.string().optional(),
    client: z.string().optional(),
    content: content.optional(),
    removed: z.boolean().optional(),
    owner: person.optional(),
  }),
  /** Many empty documents at once, on Bellhaven. */
  z.object({ op: z.literal("createMany"), titles: z.array(z.string()).max(500) }),
  z.object({ op: z.literal("row"), id: uuid }),
  z.object({ op: z.literal("content"), id: uuid }),
  z.object({ op: z.literal("state"), id: uuid, person }),
  z.object({ op: z.literal("opened"), id: uuid, person, at: z.string() }),
  z.object({ op: z.literal("remove"), id: uuid, person: person.optional() }),
  z.object({ op: z.literal("filing"), id: uuid }),
  z.object({ op: z.literal("uses"), template: z.string() }),
  z.object({ op: z.literal("idByTitle"), title: z.string() }),
  z.object({ op: z.literal("clientId"), name: z.string() }),
  z.object({ op: z.literal("matterId"), number: z.string() }),
  z.object({ op: z.literal("personId"), person }),
  /** A client of the firm's, deleted or not. */
  z.object({ op: z.literal("addClient"), name: z.string(), deleted: z.boolean().optional() }),
  /** A matter on a client by name: in intake (the default), open with nothing in its way, or closed. */
  z.object({
    op: z.literal("addMatter"),
    client: z.string(),
    name: z.string(),
    status: z.enum(["intake", "open", "closed"]).optional(),
  }),
  /** A matter in intake that has sat `days` in the first of its stages that has a limit. */
  z.object({ op: z.literal("stallMatter"), id: uuid, days: z.number().int().positive() }),
  /** Deletes for good: these documents, or those whose title starts with a prefix. */
  z.object({
    op: z.literal("deleteDocuments"),
    ids: z.array(uuid).optional(),
    titleStartsWith: z.string().min(1).optional(),
  }),
  /** Deletes for good the clients with this name, with their matters, documents, events, notes and tasks. */
  z.object({ op: z.literal("deleteClients"), name: z.string() }),
  /** As `person`, through the lease's function: takes a document's lease, or says who holds it. */
  z.object({ op: z.literal("lock"), id: uuid, person }),
  /** As `person`, through the lease's function: asks the holder to hand a document over. */
  z.object({ op: z.literal("askToEdit"), id: uuid, person }),
  /** As `person`, the holder: answers the oldest open request to edit (Hand over, or Keep editing). */
  z.object({ op: z.literal("answerAsk"), id: uuid, person, handOver: z.boolean() }),
  /** As `person`: saves a document's text at its current revision, as their editor would. */
  z.object({ op: z.literal("saveAs"), id: uuid, person, content }),
  /** Moves a lease's last heartbeat back: a tab that closed without letting it go. */
  z.object({ op: z.literal("ageLock"), id: uuid, seconds: z.number().int().min(0).max(3600) }),
  /** Who holds a document's lease (their name), if anyone; and the open requests to edit, by name. */
  z.object({ op: z.literal("lease"), id: uuid }),
  /** The firm's default paragraph styles as stored (null for none), or clears them: Spector's again. */
  z.object({ op: z.literal("styleDefaults") }),
  z.object({ op: z.literal("clearStyleDefaults") }),
  z.object({ op: z.literal("firmWords") }),
  z.object({ op: z.literal("deleteFirmWords"), words: z.array(z.string().max(64)).max(50) }),
  /** Review tables: records filed on a seeded matter (by number), as Dana, with no bytes; ids in order. */
  z.object({
    op: z.literal("addRecords"),
    matter: z.string(),
    names: z.array(z.string().min(1)).min(1).max(20),
    /** Each record's first page, read as this text (the name, then this). */
    page: z.string().min(1).max(5000).optional(),
    /** That page is all there is, and the record is read to its end. */
    ready: z.boolean().optional(),
  }),
  /** Reads a record's first page again, as other text: what a reprocessed record looks like. */
  z.object({ op: z.literal("rewritePage"), name: z.string(), text: z.string().min(1).max(5000) }),
  /** Leaves a page as one that was read before the number printed on it was kept. */
  z.object({ op: z.literal("forgetPrintedPage"), name: z.string(), page: z.number().int().min(1) }),
  /** Leaves a record as a reading that failed before its first page was stored does. */
  z.object({ op: z.literal("failRecord"), name: z.string(), failure: z.string().min(1).max(500) }),
  /**
   * Deletes the review tables named with one of these prefixes, and the records named with one. All at once: a record
   * whose page another one repeats can't be deleted before it.
   */
  z.object({ op: z.literal("deleteReviewTables"), prefixes: z.array(z.string().min(3)).min(1).max(20) }),
  /** Deletes the firm's own templates named with this prefix (never Spector's starters). */
  z.object({ op: z.literal("deleteTemplates"), prefix: z.string().min(3) }),
  /** Deletes the firm's own clauses titled with this prefix (never Spector's starters). */
  z.object({ op: z.literal("deleteClauses"), prefix: z.string().min(3) }),
]);

/** The ops that act as a person, under the walls, through the database's own functions. */
const AS_PERSON = new Set<E2eOp["op"]>(["lock", "askToEdit", "answerAsk", "saveAs"]);
export type E2eOp = z.infer<typeof e2eOp>;

const EMPTY = { type: "doc", content: [{ type: "paragraph" }] };

async function must<T>(value: Promise<T | null>, what: string): Promise<T> {
  const found = await value;
  if (found === null) throw new Error(`No ${what}.`);
  return found;
}

/** Runs one op as the server (past the walls), and returns its answer. */
export async function runE2eOp(q: Queryable, op: E2eOp): Promise<unknown> {
  const firm = SEED.firmId;
  const who = (p: z.infer<typeof person> | undefined) => SEED.people[p ?? "dana"];
  switch (op.op) {
    case "create": {
      let clientId: string;
      let matterId: string | null = null;
      if (op.matter) {
        const m = await must(
          row<{ id: string; client_id: string }>(
            q,
            "select id, client_id from public.matters where workspace_id = $1 and number = $2",
            [firm, op.matter],
          ),
          `matter ${op.matter}`,
        );
        clientId = m.client_id;
        matterId = m.id;
      } else {
        const c = await must(
          row<{ id: string }>(
            q,
            "select id from public.clients where workspace_id = $1 and name = $2 and deleted_at is null",
            [firm, op.client ?? "Bellhaven Marine Supply Inc."],
          ),
          `client ${op.client}`,
        );
        clientId = c.id;
      }
      const doc = op.content ?? EMPTY;
      const owner = who(op.owner);
      const made = await must(
        row<{ id: string }>(
          q,
          `insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, owner_id, created_by, updated_by, deleted_at, deleted_by)
           values ($1, $2, $3, $4, $5::jsonb, $6, $7, $7, $7, case when $8::boolean then now() end, case when $8::boolean then $7::uuid end)
           returning id`,
          [
            firm,
            clientId,
            matterId,
            op.title,
            JSON.stringify(doc),
            bodyText(doc as DocJSON),
            owner,
            op.removed === true,
          ],
        ),
        "document",
      );
      return made.id;
    }
    case "createMany": {
      const c = await must(
        row<{ id: string }>(
          q,
          "select id from public.clients where workspace_id = $1 and name = 'Bellhaven Marine Supply Inc.'",
          [firm],
        ),
        "Bellhaven",
      );
      const made = await rows<{ id: string }>(
        q,
        `insert into public.documents (workspace_id, client_id, title, content, owner_id, created_by, updated_by)
         select $1, $2, t, $3::jsonb, $4, $4, $4 from unnest($5::text[]) as t returning id`,
        [firm, c.id, JSON.stringify(EMPTY), SEED.people.dana, op.titles],
      );
      return made.map((d) => d.id);
    }
    case "row":
      return must(
        row(
          q,
          "select title, body_text, revision, deleted_at, updated_at from public.documents where id = $1",
          [op.id],
        ),
        "document",
      );
    case "content":
      return (
        await must(
          row<{ content: unknown }>(q, "select content from public.documents where id = $1", [
            op.id,
          ]),
          "document",
        )
      ).content;
    case "state":
      return (
        (await row(
          q,
          "select starred, last_opened_at from public.document_user_state where document_id = $1 and user_id = $2",
          [op.id, who(op.person)],
        )) ?? {
          starred: false,
          last_opened_at: null,
        }
      );
    case "opened":
      await q.query(
        `insert into public.document_user_state (document_id, workspace_id, user_id, last_opened_at)
         select id, workspace_id, $2, $3::timestamptz from public.documents where id = $1
         on conflict (document_id, user_id) do update set last_opened_at = excluded.last_opened_at`,
        [op.id, who(op.person), op.at],
      );
      return null;
    case "remove":
      await q.query(
        "update public.documents set deleted_at = now(), deleted_by = $2 where id = $1",
        [op.id, who(op.person)],
      );
      return null;
    case "filing": {
      const r = await must(
        row<{ client_name: string; matter_number: string | null }>(
          q,
          `select c.name as client_name, m.number as matter_number
         from public.documents d join public.clients c on c.id = d.client_id left join public.matters m on m.id = d.matter_id where d.id = $1`,
          [op.id],
        ),
        "document",
      );
      return { client: r.client_name, matter: r.matter_number };
    }
    case "uses": {
      const r = await row<{ n: number }>(
        q,
        `select count(*)::int as n from public.documents d join public.document_templates t on t.id = d.template_id
         where d.workspace_id = $1 and t.source = 'spector' and t.name = $2`,
        [firm, op.template],
      );
      return r?.n ?? 0;
    }
    case "idByTitle":
      return (
        await must(
          row<{ id: string }>(
            q,
            "select id from public.documents where workspace_id = $1 and title = $2",
            [firm, op.title],
          ),
          `document ${op.title}`,
        )
      ).id;
    case "clientId":
      return (
        await must(
          row<{ id: string }>(
            q,
            "select id from public.clients where workspace_id = $1 and name = $2",
            [firm, op.name],
          ),
          `client ${op.name}`,
        )
      ).id;
    case "matterId":
      return (
        await must(
          row<{ id: string }>(
            q,
            "select id from public.matters where workspace_id = $1 and number = $2",
            [firm, op.number],
          ),
          `matter ${op.number}`,
        )
      ).id;
    case "personId":
      return SEED.people[op.person];
    case "addClient": {
      const made = await must(
        row<{ id: string }>(
          q,
          `insert into public.clients (workspace_id, name, kind, created_by, deleted_at, deleted_by)
           values ($1, $2, 'organization', $3, case when $4::boolean then now() end, case when $4::boolean then $3::uuid end) returning id`,
          [firm, op.name, SEED.people.dana, op.deleted === true],
        ),
        "client",
      );
      return made.id;
    }
    case "stallMatter":
      await q.query(
        `update public.matters m set intake_stage_id = (select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
           where p.workspace_id = $1 and p.kind = 'intake' and s.stalled_after_days is not null order by s.position limit 1)
         where m.workspace_id = $1 and m.id = $2`,
        [firm, op.id],
      );
      await q.query("update public.matters set intake_entered_at = now() - make_interval(days => $3) where workspace_id = $1 and id = $2", [firm, op.id, op.days]);
      return null;
    case "addMatter": {
      const c = await must(
        row<{ id: string }>(
          q,
          "select id from public.clients where workspace_id = $1 and name = $2 and deleted_at is null",
          [firm, op.client],
        ),
        `client ${op.client}`,
      );
      const made = await must(
        row<{ id: string; number: string }>(
          q,
          `insert into public.matters (workspace_id, client_id, name, status, closed_on, created_by)
           values ($1, $2, $3, $4::public.matter_status, case when $4 = 'closed' then current_date end, $5) returning id, number`,
          [firm, c.id, op.name, op.status === "closed" ? "closed" : "intake", SEED.people.dana],
        ),
        "matter",
      );
      if (op.status === "open") {
        await q.query(
          `update public.matters set status = 'open', access = 'open', lead_id = $2, conflicts_status = 'cleared', conflicts_checked_at = now(), engagement_status = 'signed',
             practice_area = 'Transportation', fee_terms = 'hourly'
           where id = $1`,
          [made.id, SEED.people.dana],
        );
      }
      return made;
    }
    case "deleteDocuments":
      // Only what a test made: never the sample documents, whatever the ids or the prefix.
      if (op.ids?.some((id) => id.startsWith(SEEDED_ID)))
        throw new Refused("A sample document is not for tests to delete.");
      if (op.ids?.length)
        await q.query(
          "delete from public.documents where workspace_id = $1 and id = any($2::uuid[])",
          [firm, op.ids],
        );
      if (op.titleStartsWith)
        await q.query(
          "delete from public.documents where workspace_id = $1 and left(title, $3) = $2 and id::text not like $4",
          [firm, op.titleStartsWith, op.titleStartsWith.length, `${SEEDED_ID}%`],
        );
      return null;
    case "deleteClients": {
      const ids = (
        await rows<{ id: string }>(
          q,
          "select id from public.clients where workspace_id = $1 and name = $2",
          [firm, op.name],
        )
      ).map((c) => c.id);
      if (ids.some((id) => id.startsWith(SEEDED_ID)))
        throw new Refused("A sample client is not for tests to delete.");
      if (ids.length) {
        // What a merge moved sits on the kept client, whatever matter it's about.
        for (const table of ["tasks", "activities", "events", "documents", "matters", "people"])
          await q.query(`delete from public.${table} where client_id = any($1::uuid[])`, [ids]);
        await q.query("delete from public.clients where id = any($1::uuid[])", [ids]);
      }
      return null;
    }
    case "lock":
      return row(q, "select held, holder_name from public.document_lock_acquire(doc => $1)", [
        op.id,
      ]);
    case "askToEdit":
      return (
        await must(
          row<{ id: string | null }>(q, "select public.document_edit_request(doc => $1) as id", [
            op.id,
          ]),
          "request to edit",
        )
      ).id;
    case "answerAsk": {
      const ask = await must(
        row<{ id: string }>(
          q,
          "select id from public.document_edit_requests where document_id = $1 and answered_at is null order by created_at, id limit 1",
          [op.id],
        ),
        "request to edit",
      );
      return (
        await must(
          row<{ ok: boolean }>(
            q,
            "select public.document_edit_answer(request => $1, hand_over => $2) as ok",
            [ask.id, op.handOver],
          ),
          "answer",
        )
      ).ok;
    }
    case "saveAs": {
      const at = await must(
        row<{ revision: number }>(q, "select revision from public.documents where id = $1", [
          op.id,
        ]),
        "document",
      );
      return (
        await must(
          row<{ revision: number }>(
            q,
            "select public.document_save(doc => $1, expected_revision => $2, content => $3::jsonb, body_text => $4) as revision",
            [op.id, at.revision, JSON.stringify(op.content), bodyText(op.content as DocJSON)],
          ),
          "save",
        )
      ).revision;
    }
    case "ageLock":
      await q.query(
        "update public.document_locks set heartbeat_at = now() - make_interval(secs => $2) where document_id = $1",
        [op.id, op.seconds],
      );
      return null;
    case "lease": {
      const held = await row<{ holder: string | null }>(
        q,
        `select p.display_name as holder from public.document_locks l left join public.profiles p on p.id = l.holder_id
         where l.document_id = $1`,
        [op.id],
      );
      const asks = await rows<{ name: string | null }>(
        q,
        `select p.display_name as name from public.document_edit_requests r left join public.profiles p on p.id = r.requester_id
         where r.document_id = $1 and r.answered_at is null order by r.created_at`,
        [op.id],
      );
      return { holder: held?.holder ?? null, asks: asks.map((a) => a.name) };
    }
    case "styleDefaults":
      return (
        (
          await row<{ styles: unknown }>(
            q,
            "select styles from public.document_style_defaults where workspace_id = $1",
            [firm],
          )
        )?.styles ?? null
      );
    case "addRecords": {
      const ids: string[] = [];
      for (const name of op.names) {
        const made = await must(
          row<{ id: string }>(
            q,
            `insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
             select m.id, $3, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 1000, 'application/pdf', '', $4
             from public.matters m where m.workspace_id = $1 and m.number = $2
             returning id`,
            [firm, op.matter, name, SEED.people.dana],
          ),
          `matter ${op.matter}`,
        );
        ids.push(made.id);
        if (op.page)
          await q.query(
            `insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality)
             select $1, f.workspace_id, f.matter_id, 1, $2, 'layer', 'ok' from public.evidence_files f where f.id = $1`,
            [made.id, `${name}. ${op.page}`],
          );
        if (op.ready) await q.query("update public.evidence_files set status = 'ready', page_count = 1, processed_at = now() where id = $1", [made.id]);
      }
      return ids;
    }
    case "rewritePage": {
      const f = await must(
        row<{ id: string }>(q, "select id from public.evidence_files where workspace_id = $1 and name = $2", [firm, op.name]),
        `record ${op.name}`,
      );
      await q.query("delete from public.evidence_pages where file_id = $1", [f.id]);
      await q.query(
        `insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality)
         select $1, f.workspace_id, f.matter_id, 1, $2, 'ocr', 'ok' from public.evidence_files f where f.id = $1`,
        [f.id, op.text],
      );
      return null;
    }
    case "forgetPrintedPage": {
      const p = await must(
        row<{ id: string; file_id: string; text: string; text_source: string; quality: string; image_path: string | null }>(
          q,
          `select p.id, p.file_id, p.text, p.text_source, p.quality, p.image_path
           from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
           where f.workspace_id = $1 and f.name = $2 and p.page_no = $3`,
          [firm, op.name, op.page],
        ),
        `page ${op.page} of ${op.name}`,
      );
      // A page never changes once it's written, so it's written again.
      await q.query("delete from public.evidence_pages where id = $1", [p.id]);
      await q.query(
        `insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality, image_path)
         select $1, f.workspace_id, f.matter_id, $2, $3, $4, $5, $6 from public.evidence_files f where f.id = $1`,
        [p.file_id, op.page, p.text, p.text_source, p.quality, p.image_path],
      );
      return null;
    }
    case "failRecord": {
      const f = await must(
        row<{ id: string }>(q, "select id from public.evidence_files where workspace_id = $1 and name = $2", [firm, op.name]),
        `record ${op.name}`,
      );
      await q.query("delete from public.evidence_pages where file_id = $1", [f.id]);
      await q.query("update public.evidence_files set status = 'failed', failure = $2, page_count = null where id = $1", [f.id, op.failure]);
      return null;
    }
    case "deleteReviewTables": {
      const like = op.prefixes.map((prefix) => `${prefix.replace(/[\\%_]/g, "\\$&")}%`);
      await q.query("delete from public.review_tables where workspace_id = $1 and name like any($2::text[])", [
        firm,
        like,
      ]);
      await q.query("delete from public.evidence_files where workspace_id = $1 and name like any($2::text[])", [
        firm,
        like,
      ]);
      return null;
    }
    case "deleteTemplates": {
      const like = `${op.prefix.replace(/[\\%_]/g, "\\$&")}%`;
      await q.query(
        "delete from public.document_templates where workspace_id = $1 and source = 'firm' and name like $2",
        [firm, like],
      );
      return null;
    }
    case "deleteClauses": {
      const like = `${op.prefix.replace(/[\\%_]/g, "\\$&")}%`;
      await q.query(
        "delete from public.agreement_clauses where workspace_id = $1 and source = 'firm' and title like $2",
        [firm, like],
      );
      return null;
    }
    case "clearStyleDefaults":
      await q.query("delete from public.document_style_defaults where workspace_id = $1", [firm]);
      return null;
    case "firmWords":
      return (
        await rows<{ word: string }>(
          q,
          "select word from public.firm_words where workspace_id = $1 order by lower(word)",
          [firm],
        )
      ).map((r) => r.word);
    case "deleteFirmWords":
      await q.query(
        "delete from public.firm_words where workspace_id = $1 and lower(word) = any($2::text[])",
        [firm, op.words.map((w) => w.toLowerCase())],
      );
      return null;
  }
}

/** Reads the request and runs it on the local database; a plain 404 when the request is not allowed here. */
export async function handleE2eRequest(request: Request): Promise<Response> {
  if (!e2eRequestAllowed(process.env, request.headers)) return new Response(null, { status: 404 });
  const parsed = e2eOp.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  // The local database only: this route can never reach a hosted one, even if its gate changed.
  const db = await localDbFromEnv(process.env);
  if (!db) return new Response(null, { status: 404 });
  const op = parsed.data;
  try {
    // A person's own acts go through the database as them, under the walls; the rest as the server.
    const result =
      AS_PERSON.has(op.op) && "person" in op && op.person
        ? await db.asMember(SEED.people[op.person], (q) => runE2eOp(q, op))
        : await db.asServer((q) => runE2eOp(q, op));
    return Response.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof Refused) return Response.json({ error: err.message }, { status: 400 });
    console.error("[spector] A Docs test-data request failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
