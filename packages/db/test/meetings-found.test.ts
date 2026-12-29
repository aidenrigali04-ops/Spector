import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings, redesign R5: meetings found by title and notes (⌘K, and Meetings' own lists). The functions ask who may
 * open a meeting in their own way, so that a large firm's are found quickly, and these tests hold them to what the
 * policies say, for everyone. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Sam organizes. Dev is an attorney on nothing walled, and a guest at one private event. Priya leads the walled Falcon
 * matter. Rachel owns the firm. Olu is in another one.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7e01";
const SAM = "00000000-0000-4000-8000-0000000c7e02";
const PRIYA = "00000000-0000-4000-8000-0000000c7e03";
const DEV = "00000000-0000-4000-8000-0000000c7e04";
const OLU = "00000000-0000-4000-8000-0000000c7e05";
const EVERYONE = { RACHEL, SAM, PRIYA, DEV, OLU };

let db: TestPg;
let firm: string;
let other: string;
let acme: string;
let acmeMatter: string;
let leaseMatter: string;
let falcon: string;

const id = async (sql: string, params: unknown[]) => (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
const titles = async (tx: TestTx, sql: string, params: unknown[]) => (await tx.query<{ title: string }>(sql, params)).rows.map((r) => r.title);

/** How many days ago each was, by title: the newest first in every list. */
async function meeting(title: string, daysAgo: number, m: { firm?: string; client?: string | null; matter?: string | null; by?: string; event?: string | null; state?: "completed" | "canceled" } = {}) {
  const made = await id(
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, organizer_id, created_by, starts_at, ends_at, time_zone, event_id)
     values ($1, $2, $3, $4, $5, $5, now() - make_interval(days => $6), now() - make_interval(days => $6) + interval '1 hour', 'America/New_York', $7) returning id`,
    [m.firm ?? firm, title, m.client ?? null, m.matter ?? null, m.by ?? SAM, daysAgo, m.event ?? null],
  );
  if (m.state) {
    // Completed by someone: whoever ran it.
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [m.by ?? SAM]);
    await db.query("update public.meeting_sessions set state = $2 where id = $1", [made, m.state]);
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
  return made;
}
const event = (title: string, e: { matter: string | null; client?: string | null; visibility?: "default" | "private" }) =>
  id(
    `insert into public.events (workspace_id, kind, title, client_id, matter_id, all_day, starts_at, ends_at, time_zone, visibility, organizer_id, created_by)
     values ($1, 'meeting', $2, $3, $4, false, now() - interval '1 day', now(), 'America/New_York', $5, $6, $6) returning id`,
    [firm, title, e.client ?? null, e.matter, e.visibility ?? "default", SAM],
  );
const note = (session: string, author: string, body: string, visibility: "private" | "matter" = "matter") =>
  db.query("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) select id, workspace_id, $2, $3, $4 from public.meeting_sessions where id = $1", [session, author, body, visibility]);

beforeAll(async () => {
  db = await createTestDb();
  for (const [name, user] of Object.entries(EVERYONE)) await createUser(db, user, `${name.toLowerCase()}@haleortiz.example`);
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  other = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Okoro Law', $1) returning id", [OLU]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [firm, SAM, PRIYA, DEV]);
  const client = (name: string) => id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id", [firm, name, RACHEL]);
  const matter = (c: string, name: string, access: string, by: string) =>
    id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, $3, $4, 'Litigation', $5) returning id", [firm, c, name, access, by]);
  acme = await client("Acme Supply Co");
  acmeMatter = await matter(acme, "Acme supply dispute", "open", RACHEL);
  leaseMatter = await matter(acme, "Acme warehouse lease", "open", RACHEL);
  falcon = await matter(await client("Falcon Aerospace"), "Falcon acquisition", "walled", PRIYA);

  const kickoff = await meeting("Acme kickoff", 1, { matter: acmeMatter, event: await event("Acme kickoff", { matter: acmeMatter }) });
  await note(kickoff, SAM, "They'll send the invoices. José wants the cure period in writing.");
  await note(kickoff, DEV, "Mediation looks likely.", "private");
  // Its event is private: Sam's, and Dev is asked to it.
  const quiet = await event("Settlement range", { matter: acmeMatter, visibility: "private" });
  await db.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [quiet, firm, DEV]);
  const settlement = await meeting("Settlement range", 2, { matter: acmeMatter, event: quiet });
  await note(settlement, SAM, "The insurer pays the mediation.");
  // Its event was moved to the walled matter after it started.
  await meeting("Moved to Falcon", 3, { matter: acmeMatter, event: await event("Moved to Falcon", { matter: falcon }) });
  const walled = await meeting("Falcon board call", 4, { matter: falcon, by: PRIYA });
  await note(walled, PRIYA, "The mediation clause stays.");
  await note(await meeting("Lease walkthrough", 5, { matter: leaseMatter, by: DEV }), DEV, "Roof repairs. Mediation before any claim.");
  await meeting("Lease signing", 6, { matter: leaseMatter, state: "canceled" });
  await meeting("Annual review with Acme", 7, { client: acme, state: "completed" });
  await note(await meeting("Partners' lunch", 8, { by: RACHEL }), RACHEL, "Hiring. The lease on the fourth floor.");
  await meeting("Mediation training", 9, { by: PRIYA, state: "completed" });
  await meeting("Next week's mediation", -7, { matter: acmeMatter });
  await meeting("Okoro mediation", 1, { firm: other, by: OLU });
}, 60_000);

const IN = `select s.title from private.meetings_in($1, $2, $3, $4::text[], $5, $6) with ordinality f (id, by_title, n) join public.meeting_sessions s on s.id = f.id order by f.n`;

describe("who finds what", () => {
  it("the same meetings the policies let each person read, and no others", async () => {
    const all = (await db.query<{ id: string }>("select id from public.meeting_sessions")).rows.map((r) => r.id);
    const seen: Record<string, number> = {};
    for (const [name, user] of Object.entries(EVERYONE)) {
      const { policies, asked } = await asUser(db, user, async (tx) => ({
        policies: (await tx.query<{ id: string }>("select id from public.meeting_sessions")).rows.map((r) => r.id).sort(),
        asked: (await tx.query<{ id: string }>("select id from private.open_meetings($1::uuid[]) x (id)", [all])).rows.map((r) => r.id).sort(),
      }));
      expect(asked, name).toEqual(policies);
      seen[name] = policies.length;
    }
    // They do differ from one person to the next.
    expect(seen).toEqual({ RACHEL: 7, SAM: 8, PRIYA: 9, DEV: 8, OLU: 1 });
  });

  it("each folder has what a plain read of it has, the newest first", async () => {
    const plain: Record<string, string> = {
      home: "s.starts_at <= now()",
      all: "true",
      shared: "s.organizer_id <> auth.uid()",
      mine: "(s.organizer_id = auth.uid() or exists (select 1 from public.meeting_notes n where n.session_id = s.id and n.author_id = auth.uid()))",
      unfiled: "s.matter_id is null and s.state <> 'canceled'",
      matter: "s.matter_id = $2",
    };
    for (const [name, user] of Object.entries(EVERYONE))
      await asUser(db, user, async (tx) => {
        for (const [folder, where] of Object.entries(plain))
          for (const matter of folder === "matter" ? [acmeMatter, leaseMatter, falcon] : [null]) {
            const expected = await titles(tx, `select s.title from public.meeting_sessions s where s.workspace_id = $1 and ${where} order by s.starts_at desc`, matter ? [firm, matter] : [firm]);
            expect(await titles(tx, IN, [firm, folder, matter, null, false, 100]), `${name}, ${folder}`).toEqual(expected);
            expect(await titles(tx, IN, [firm, folder, matter, null, false, 2]), `${name}, ${folder}, two`).toEqual(expected.slice(0, 2));
          }
      });
  });

  it("the sidebar's folders count what each person can open", async () => {
    for (const [name, user] of Object.entries(EVERYONE))
      await asUser(db, user, async (tx) => {
        const matters = await tx.query(
          `select m.id as matter_id, m.name, count(*)::int as meetings from public.meeting_sessions s join public.matters m on m.id = s.matter_id
           where s.workspace_id = $1 and s.state <> 'canceled' group by m.id, m.name order by max(s.starts_at) desc, m.name`,
          [firm],
        );
        const unfiled = await tx.query<{ n: number }>("select count(*)::int as n from public.meeting_sessions s where s.workspace_id = $1 and s.matter_id is null and s.state <> 'canceled'", [firm]);
        const folders = (await tx.query("select * from private.meeting_folders($1, 8)", [firm])).rows;
        // Someone from another firm is told nothing, not even none.
        expect(folders, name).toEqual(user === OLU ? [] : [{ matter_id: null, name: null, meetings: unfiled.rows[0]!.n }, ...matters.rows]);
        expect((await tx.query("select * from private.meeting_folders($1, 1)", [firm])).rows).toEqual(folders.slice(0, 2));
      });
  });
});

describe("words", () => {
  const find = (user: string, terms: string[], titlesFirst = true, take = 10) => asUser(db, user, (tx) => titles(tx, IN, [firm, "all", null, terms, titlesFirst, take]));

  it("in titles first, then in the notes the person can read, the newest first in each", async () => {
    const said = ["'mediation':*"];
    expect(await find(SAM, said)).toEqual(["Next week's mediation", "Mediation training", "Settlement range", "Lease walkthrough"]);
    // Dev's own private note counts for Dev; Rachel isn't asked to the private event; the walled matter is Priya's.
    expect(await find(DEV, said)).toEqual(["Next week's mediation", "Mediation training", "Acme kickoff", "Settlement range", "Lease walkthrough"]);
    expect(await find(RACHEL, said)).toEqual(["Next week's mediation", "Mediation training", "Lease walkthrough"]);
    expect(await find(PRIYA, said)).toEqual(["Next week's mediation", "Mediation training", "Falcon board call", "Lease walkthrough"]);
    expect(await find(OLU, said)).toEqual([]);
    expect(await find(DEV, said, false)).toEqual(["Next week's mediation", "Acme kickoff", "Settlement range", "Lease walkthrough", "Mediation training"]);
    expect(await find(DEV, said, true, 3)).toEqual(["Next week's mediation", "Mediation training", "Acme kickoff"]);
  });

  it("every one of them, some in the title and some in a note, without case or accents", async () => {
    expect(await find(RACHEL, ["'acme':*", "'jose':*"])).toEqual(["Acme kickoff"]);
    expect(await find(RACHEL, ["'cure' <-> 'period'"])).toEqual(["Acme kickoff"]);
    expect(await find(RACHEL, ["'period' <-> 'cure'"])).toEqual([]);
    expect(await find(RACHEL, ["'lease':*"])).toEqual(["Lease walkthrough", "Lease signing", "Partners' lunch"]);
    expect(await find(RACHEL, ["'lease':*", "'zebra':*"])).toEqual([]);
    expect(await find(RACHEL, [])).toEqual([]);
    expect(await asUser(db, RACHEL, async (tx) => (await tx.query("select by_title from private.meetings_in($1, 'all', null, $2::text[], true, 10)", [firm, ["'acme':*", "'jose':*"]])).rows)).toEqual([{ by_title: false }]);
  });

  it("a search in a folder stays in it", async () => {
    expect(await asUser(db, DEV, (tx) => titles(tx, IN, [firm, "matter", leaseMatter, ["'mediation':*"], false, 10]))).toEqual(["Lease walkthrough"]);
    expect(await asUser(db, DEV, (tx) => titles(tx, IN, [firm, "mine", null, ["'mediation':*"], false, 10]))).toEqual(["Acme kickoff", "Lease walkthrough"]);
  });
});

// Last: it adds a meeting and a person the tests above don't count.
describe("a matter shared with somebody to look at", () => {
  it("they find its meetings as its team does, and nobody else on nothing does", async () => {
    const VERA = "00000000-0000-4000-8000-0000000c7e06";
    await createUser(db, VERA, "vera@haleortiz.example");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, VERA]);
    const matter = await id("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Acme dock lease', 'team', $3, $3) returning id", [firm, acme, SAM]);
    const dock = await meeting("Dock call", 1, { matter });
    await note(dock, SAM, "The dock opens in May.");
    const finds = (who: string) =>
      asUser(db, who, async (tx) => ({
        read: (await tx.query<{ id: string }>("select id from public.meeting_sessions where matter_id = $1", [matter])).rows.map((r) => r.id),
        found: (await tx.query<{ id: string }>("select id from private.open_meetings($1::uuid[]) x (id)", [[dock]])).rows.map((r) => r.id),
      }));
    expect(await finds(VERA)).toEqual({ read: [], found: [] });
    await db.query("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [firm, VERA, matter, SAM]);
    expect(await finds(VERA)).toEqual({ read: [dock], found: [dock] });
    expect(await finds(SAM)).toEqual({ read: [dock], found: [dock] });
    expect(await finds(DEV)).toEqual({ read: [], found: [] });
  });
});
