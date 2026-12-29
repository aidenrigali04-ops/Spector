import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { Tooltip } from "radix-ui";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A matter's and a client's page for somebody they were shared with to view: they read what the team reads, and there's
 * nothing on it to change. The pages themselves, reading a local Postgres on disk with the seeded firm. What the actions
 * say is in view-only.test.ts.
 */

let db: SpectorDb | null = null;
const { dana } = SEED.people;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00";
let signedIn: string = dana;
const viewer = () => ({
  id: signedIn, name: signedIn === dana ? "Dana Okafor" : "Alex Kim", email: "", role: signedIn === dana ? "owner" : "attorney",
  firm: { id: SEED.firmId, name: SEED.firmName, timezone: "America/New_York" },
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {}, cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/matters",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin", getViewer: async () => viewer(), getViewerOrNull: async () => viewer(),
}));
vi.mock("@/lib/member", async (original) => ({ ...(await original<typeof import("@/lib/member")>()), requireMember: async () => ({ userId: signedIn, firmId: SEED.firmId, role: viewer().role }) }));
vi.mock("@/components/viewer", async (original) => ({ ...(await original<typeof import("@/components/viewer")>()), useViewer: () => viewer(), useViewerOrNull: () => viewer() }));
vi.mock("@/components/shell/shell-context", async (original) => {
  const preview = { open: false };
  const shell = new Proxy({ notify: () => {}, startChat: () => {}, preview }, { get: (t, k) => (k in t ? t[k as keyof typeof t] : undefined) });
  return { ...(await original<typeof import("@/components/shell/shell-context")>()), useShell: () => shell, useShellOrNull: () => shell };
});

const { WithMember } = await import("@/components/shell/signed-in");
const { PageFrame } = await import("@/components/shell/page-frame");
const MatterPage = (await import("./[id]/page")).default;
const ClientPage = (await import("../clients/[id]/page")).default;
const RecordPage = (await import("./[id]/records/[fileId]/page")).default;
const ReviewTablePage = (await import("../review-tables/[id]/page")).default;
const TheoryPage = (await import("./[id]/theory/page")).default;
const { theoryAction } = await import("./[id]/theory/actions");
const MeetingPage = (await import("../meetings/[id]/page")).default;
const OutboxPage = (await import("./[id]/outbox/page")).default;
const InvoiceRoute = (await import("../invoices/[id]/page")).default;
const AgreementPage = (await import("../agreements/[id]/page")).default;

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let client: string;
let matter: string;
let record: string;
let table: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const one = async (sql: string, params: unknown[]) => (await q<{ id: string }>(`${sql} returning id`, params))[0]!.id;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-view-only-pages-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'alex@example.com')", [ALEX]);
  await q("insert into public.profiles (id, email, display_name) values ($1, 'alex@example.com', 'Alex Kim') on conflict (id) do update set display_name = 'Alex Kim'", [ALEX]);
  await q("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'attorney', now() - interval '1 day')", [SEED.firmId, ALEX]);
  client = await one("insert into public.clients (workspace_id, kind, name, status, responsible_id, created_by) values ($1, 'organization', 'Marlowe Freight', 'client', $2, $2)", [SEED.firmId, dana]);
  matter = await one("insert into public.matters (workspace_id, client_id, name, number, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'V-1', 'team', $3, $3)", [SEED.firmId, client, dana]);
  const ines = await one("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Ines', 'Reyes', $3)", [SEED.firmId, client, dana]);
  await q("insert into public.matter_parties (workspace_id, matter_id, person_id, role, created_by) values ($1, $2, $3, 'witness', $4)", [SEED.firmId, matter, ines, dana]);
  await q("insert into public.tasks (workspace_id, matter_id, title, assignee_id, created_by) values ($1, $2, 'Call the clerk', $3, $3)", [SEED.firmId, matter, dana]);
  await q("insert into public.activities (workspace_id, matter_id, kind, body, created_by) values ($1, $2, 'note', 'Read this first', $3)", [SEED.firmId, matter, dana]);
  record = await one("insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, status, page_count, uploaded_by) values ($1, $2, 'Lease file.pdf', repeat('a', 64), 100, 'application/pdf', 'x/lease.pdf', 'ready', 1, $3)", [SEED.firmId, matter, dana]);
  const read = await one("insert into public.evidence_pages (workspace_id, matter_id, file_id, page_no, text, text_source, quality) values ($1, $2, $3, 1, 'Rent is due. Rent is due.', 'layer', 'ok')", [SEED.firmId, matter, record]);
  await q("insert into public.evidence_page_comparisons (page_id, workspace_id, matter_id, revision, span_start, span_end, outcome, compared_by) values ($1, $2, $3, 1, 0, 25, 'matches', $4)", [read, SEED.firmId, matter, dana]);
  table = await one("insert into public.review_tables (workspace_id, matter_id, name, created_by) values ($1, $2, 'Lease terms', $3)", [SEED.firmId, matter, dana]);
  const row = await one("insert into public.review_rows (table_id, workspace_id, matter_id, file_id, file_sha256, added_by, position) values ($1, $2, $3, $4, repeat('a', 64), $5, 0)", [table, SEED.firmId, matter, record, dana]);
  const column = await one("insert into public.review_columns (table_id, workspace_id, matter_id, question, answer_type, created_by) values ($1, $2, $3, 'When is rent due?', 'text', $4)", [table, SEED.firmId, matter, dana]);
  await q("insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer, answered_by) values ($1, $2, $3, $4, $5, 'On the first', $6)", [row, column, table, SEED.firmId, matter, dana]);
  await q("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, ALEX, matter, dana]);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

/** What the page shows once it has read everything: its own loader's element, drawn as the server draws it. */
async function page(Page: (props: never) => unknown, id: string, who: string, query: string | Record<string, string> = {}, fileId?: string): Promise<{ html: string; controls: string[] }> {
  signedIn = who;
  const props = { params: Promise.resolve({ id, fileId }), searchParams: Promise.resolve(typeof query === "string" ? { tab: query } : query) };
  const frame = Page(props as never) as ReactElement<{ children: ReactElement<object> }>;
  const loader = frame.props.children;
  let drawn = await (loader.type as (p: object) => Promise<ReactElement<{ children: ReactElement }>>)(loader.props);
  // The shell's own frame reads the person again, which isn't what's asked here: only what the page puts in it.
  while (drawn.type === WithMember || drawn.type === PageFrame) drawn = drawn.type === PageFrame ? <>{drawn.props.children}</> : (drawn.props.children as typeof drawn);
  const html = renderToString(<Tooltip.Provider>{drawn}</Tooltip.Provider>).replaceAll("<!-- -->", "");
  const text = (s: string) => s.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]*>/g, "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").trim();
  const controls = [...html.matchAll(/<(button|input|select|textarea)\b([^>]*)>(?:([\s\S]*?)<\/\1>)?/g)]
    // A menu or a list that opens isn't a change by itself; a dialog is where one is made.
    .filter((m) => !/role="tab"| disabled=""/.test(m[2]!) && (!/aria-expanded=/.test(m[2]!) || /aria-haspopup="dialog"/.test(m[2]!)))
    .map((m) => /aria-label="([^"]*)"/.exec(m[2]!)?.[1]?.replaceAll("&#x27;", "'") ?? text(m[3] ?? m[2]!));
  return { html, controls };
}

/** What somebody who only reads can press: asking to work on it, a chat of their own, and ways to see more or less of what's there. */
const READS = new Set(["Ask to work on it", "Chat", "Compare versions", "Conflicts history", "All properties", "All", "Notes", "Emails", "Calls", "Meetings", "Tasks", "Stages", "Agreements"]);
const changes = (controls: string[]) => controls.filter((c) => !READS.has(c) && !/^(Note|Call|Meeting): /.test(c));

describe("a matter's page", () => {
  it("shows a viewer all of it, and nothing to change", async () => {
    const seen = await page(MatterPage, matter, ALEX);
    for (const words of ["You can view this matter. Ask Dana Okafor if you need to work on it.", "Dock lease", "Ines Reyes", "Call the clerk", "Read this first"]) expect(seen.html).toContain(words);
    for (const link of ["file", "outbox", "theory"]) expect(seen.html).toContain(`href="/matters/${matter}/${link}"`);
    expect(changes(seen.controls)).toEqual([]);
    expect(seen.controls).toEqual(expect.arrayContaining(["Ask to work on it", "Chat"]));
    const lead = await page(MatterPage, matter, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.controls).not.toContain("Ask to work on it");
    expect(lead.controls).toEqual(expect.arrayContaining(["Note", "Task", "Edit Engagement"]));
  });

  it("on every other tab too", async () => {
    for (const tab of ["activities", "events", "records", "discovery", "negotiations"]) {
      const { controls } = await page(MatterPage, matter, ALEX, tab);
      expect([tab, changes(controls)]).toEqual([tab, []]);
    }
  });
});

describe("a client's page", () => {
  it("does the same when none of its matters is theirs to work on", async () => {
    const seen = await page(ClientPage, client, ALEX);
    for (const words of ["You can view this client. Ask Dana Okafor if you need to work on it.", "Marlowe Freight", "Dock lease", "Ines Reyes"]) expect(seen.html).toContain(words);
    expect(changes(seen.controls)).toEqual([]);
    expect(seen.controls).toContain("Chat");
    const lead = await page(ClientPage, client, dana);
    expect(lead.html).not.toContain("You can view this client");
    expect(changes(lead.controls)).toEqual(expect.arrayContaining(["Note", "Task", "Add matter", "Add person"]));
  });
});

/** Looking for words in a record changes nothing. */
const FINDS = /find|search|words/i;

describe("the matter's records", () => {
  // Two places where the quoted words stand, so the page asks which one is meant.
  const at = { p: "1", s: "0-12" };

  it("a record is read, with what others found in it, and nothing to answer", async () => {
    const seen = await page(RecordPage, matter, ALEX, at, record);
    for (const words of ["You can view this matter.", "Lease file.pdf", "Rent is due.", "These words appear 2 times on this page", "The text and the image", "matches"]) expect(seen.html).toContain(words);
    expect(changes(seen.controls).filter((c) => !FINDS.test(c))).toEqual([]);
    const lead = await page(RecordPage, matter, dana, at, record);
    expect(lead.html).not.toContain("You can view this matter.");
    expect(lead.controls).toEqual(expect.arrayContaining(["It matches", "It differs", "Correct the text", "This one(place 1)"]));
  });

  it("a review table is read and exported, and not answered", async () => {
    const seen = await page(ReviewTablePage, table, ALEX);
    for (const words of ["You can view this matter.", "When is rent due?", "On the first", "Lease file.pdf"]) expect(seen.html).toContain(words);
    expect(changes(seen.controls)).toEqual([]);
    expect(seen.html).toContain("Export");
    const lead = await page(ReviewTablePage, table, dana);
    expect(lead.controls).toEqual(expect.arrayContaining(["Rename", "Add question", "Add documents"]));
  });
});

describe("the matter's case theory", () => {
  it("is read, with what was assumed at intake, and not written, marked or restored", async () => {
    signedIn = dana;
    const put = async (input: Parameters<typeof theoryAction>[1]) => {
      const r = await theoryAction(matter, input);
      if (!r.ok) throw new Error(JSON.stringify(r));
    };
    const publish = (reason: string, base: number) => put({ op: "publish", matter_id: matter, issues: [{ title: "Was notice given?", priority: "high" }], assumptions: ["The dock was open"], evidence: [], reason, base });
    await publish("First look", 0);
    await publish("After the call", 1);
    await put({ op: "add_assumption", matter_id: matter, question: "Did they give notice?", state: "unknown" });

    const seen = await page(TheoryPage, matter, ALEX);
    for (const words of ["You can view this matter. Ask Dana Okafor if you need to work on it.", "Was notice given?", "The dock was open", "After the call", "Did they give notice?"]) expect(seen.html).toContain(words);
    expect(changes(seen.controls)).toEqual([]);
    const lead = await page(TheoryPage, matter, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.controls).toEqual(expect.arrayContaining(["Publish a new version", "Restore"]));
  });
});

describe("a meeting on the matter", () => {
  it("is read, its team's notes first, with only their own attendance, consent and private notes to add", async () => {
    const call = await one(
      `insert into public.meeting_sessions (workspace_id, matter_id, client_id, title, organizer_id, created_by, starts_at, ends_at, time_zone)
       values ($1, $2, $3, 'Dock call', $4, $4, now() - interval '2 hours', now() - interval '1 hour', 'America/New_York')`, [SEED.firmId, matter, client, dana]);
    await q("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) values ($1, $2, $3, 'The dock opens in May.', 'matter')", [call, SEED.firmId, dana]);
    await q("insert into public.meeting_participants (session_id, workspace_id, user_id, invited, added_by) values ($1, $2, $3, true, $3)", [call, SEED.firmId, dana]);
    await q("insert into public.tasks (workspace_id, matter_id, client_id, title, assignee_id, created_by, meeting_id, from_text) values ($1, $2, $3, 'Send the plan', $4, $4, $5, 'send the plan')", [SEED.firmId, matter, client, dana, call]);

    const seen = await page(MeetingPage, call, ALEX);
    for (const words of ["You can view this matter. Ask Dana Okafor if you need to work on it.", "Dock call", "Team notes", "Private notes · only you", "Send the plan"]) expect(seen.html).toContain(words);
    for (const words of ["Share and move", "Open in Docs", "Everyone who can open this meeting reads these notes"]) expect(seen.html).not.toContain(words);
    expect(changes(seen.controls).filter((c) => !/^(My notes|Team notes)/.test(c))).toEqual([]);
    const lead = await page(MeetingPage, call, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.controls).toEqual(expect.arrayContaining(["Edit", "Mark completed", "Mark done: Send the plan"]));
  });
});

describe("what leaves the firm, and money", () => {
  const banner = "You can view this matter. Ask Dana Okafor if you need to work on it.";

  it("the matter's outbox is read, and nothing is packed, approved or handed off", async () => {
    const doc = await one("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, 'Demand', $4, $4, $4)", [SEED.firmId, client, matter, dana]);
    await q("insert into public.release_requests (workspace_id, client_id, matter_id, kind, title, purpose, document_id, created_by) values ($1, $2, $3, 'client_message', 'Demand to the dock', 'To send it', $4, $5)", [SEED.firmId, client, matter, doc, dana]);
    const seen = await page(OutboxPage, matter, ALEX);
    for (const words of [banner, "Demand to the dock"]) expect(seen.html).toContain(words);
    expect(changes(seen.controls)).toEqual([]);
    const lead = await page(OutboxPage, matter, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.controls).toContain("New package");
  });

  it("an invoice is read, and not sent, paid, voided or copied", async () => {
    const invoice = await one("insert into public.invoices (workspace_id, client_id, matter_id, created_by) values ($1, $2, $3, $4)", [SEED.firmId, client, matter, dana]);
    const seen = await page(InvoiceRoute, invoice, ALEX);
    expect(seen.html).toContain(banner);
    expect(changes(seen.controls)).toEqual([]);
    expect(seen.html).not.toContain(`/invoices/${invoice}/edit`);
    const lead = await page(InvoiceRoute, invoice, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.html).toContain(`/invoices/${invoice}/edit`);
  });

  it("an agreement being written is read as it stands, and not written, sent or approved", async () => {
    const agreement = await one("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Fee agreement', $4, $4)", [SEED.firmId, client, matter, dana]);
    const seen = await page(AgreementPage, agreement, ALEX);
    for (const words of [banner, "Fee agreement", "Nobody yet"]) expect(seen.html).toContain(words);
    expect(seen.html).not.toContain("Add them in Recipients");
    // Asking Spector about it changes nothing, and a step of its progress opens what it's about.
    expect(changes(seen.controls).filter((c) => !/^AI: ask Spector|^\d+To come: /.test(c))).toEqual([]);
    const lead = await page(AgreementPage, agreement, dana);
    expect(lead.html).not.toContain("You can view this matter");
    expect(lead.controls).toContain("Agreement name");
  });
});
