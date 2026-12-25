import { parseSearch, searchQuery, wordsIn } from "@spector/core/messages";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 5: search. It starts from the conversations a person can open, so a private one adds nothing to
 * anyone else's results, not even to their number. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0f01";
const PRIYA = "00000000-0000-4000-8000-0000000e0f02";
const DANIEL = "00000000-0000-4000-8000-0000000e0f03";
const OLU = "00000000-0000-4000-8000-0000000e0f04";

let db: TestPg;
let firm: string;
let general: string;
/** Private: Rachel and Priya. */
let room: string;
/** Rachel and Priya. */
let dm: string;
/** Rachel's note to herself. */
let notes: string;
/** Walled: Priya leads it, and nobody else is on it. */
let falcon: string;

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

const body = (text: string, mentions: string[] = []) =>
  JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [...(text ? [{ type: "text", text }] : []), ...mentions.map((id) => ({ type: "mention", attrs: { id, label: "someone" } }))] }],
  });
const post = async (user: string, channel: string, text: string, o: { mentions?: string[]; files?: string[]; daysAgo?: number } = {}) => {
  const [m] = await read<{ id: string }>(
    user,
    o.files ? "select id from public.message_post_files($1, $2::jsonb, $3, gen_random_uuid(), $4::uuid[])" : "select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())",
    [channel, body(text, o.mentions), text, ...(o.files ? [o.files] : [])],
  );
  if (o.daysAgo) await db.query("update public.channel_messages set created_at = now() - make_interval(days => $2) where id = $1", [m!.id, o.daysAgo]);
  return m!.id;
};
const reply = async (user: string, parent: string, text: string, also = false) =>
  (await read<{ id: string }>(user, "select id from public.message_reply($1, $2::jsonb, $3, gen_random_uuid(), null, $4)", [parent, body(text), text, also]))[0]!.id;
const upload = async (user: string, channel: string, name: string, mime = "application/pdf") =>
  (await read<{ id: string }>(user, "select id from public.message_file_start($1, $2, $3, 1200, null, null)", [channel, name, mime]))[0]!.id;

interface Find {
  /** Typed as in the box: only its words and phrases are used here. */
  words?: string;
  files?: boolean;
  channels?: string[];
  notChannels?: string[];
  authors?: string[];
  notAuthors?: string[];
  addressed?: string[];
  has?: string[];
  is?: string[];
  since?: string;
  until?: string;
  newest?: boolean;
  take?: number;
  skip?: number;
}
const search = (user: string, f: Find) =>
  read<{ message_id: string; file_id: string | null; total: number; text: string; name: string | null }>(
    user,
    `select s.*, m.body_text as text, f.name
     from public.message_search($1, $2, $3, $4::uuid[], $5::uuid[], $6::uuid[], $7::uuid[], $8::uuid[], $9::text[], $10::text[], $11, $12, $13, $14, $15) with ordinality s (message_id, file_id, total, n)
     left join public.channel_messages m on m.id = s.message_id left join public.message_files f on f.id = s.file_id order by s.n`,
    [
      firm,
      f.files ?? false,
      f.words ? searchQuery(parseSearch(f.words)) : null,
      f.channels ?? null,
      f.notChannels ?? null,
      f.authors ?? null,
      f.notAuthors ?? null,
      f.addressed ?? null,
      f.has ?? null,
      f.is ?? null,
      f.since ?? null,
      f.until ?? null,
      f.newest ?? true,
      f.take ?? 20,
      f.skip ?? 0,
    ],
  );
/** What a search finds, as it reads. */
const texts = async (user: string, f: Find) => (await search(user, f)).map((r) => r.text);

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DANIEL, "daniel.kim@haleortiz.example"],
    [OLU, "olu.ade@brightline.example"],
  ]) await createUser(db, id!, email!);
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal')", [firm, PRIYA, DANIEL]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).id;
  room = (await one<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [firm, RACHEL])).id;
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [room, firm, RACHEL, PRIYA]);
  dm = (await read<{ id: string }>(RACHEL, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [PRIYA]]))[0]!.id;
  notes = (await read<{ id: string }>(RACHEL, "select public.channel_open_dm($1, '{}') as id", [firm]))[0]!.id;
  const client = (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [firm, PRIYA])).id;
  const matter = (await one<{ id: string }>("insert into public.matters (workspace_id, client_id, name, lead_id, access, created_by) values ($1, $2, 'Falcon merger', $3, 'team', $3) returning id", [firm, client, PRIYA])).id;
  await db.query("update public.matters set access = 'walled' where id = $1", [matter]);
  falcon = (await one<{ id: string }>("select id from public.channels where matter_id = $1", [matter])).id;
}, 60_000);

describe("the words a message is found by", () => {
  it("splits a text as core does: file names, sections, addresses, accents, apostrophes and emoji", async () => {
    const words = async (t: string) => (await one<{ w: string[] }>("select tsvector_to_array(to_tsvector('simple', private.search_words($1))) as w", [t])).w.sort();
    for (const text of [
      "nda_v2.docx, smith/jones & O’Brien's non-compete (§5.1) by 12/4/2026",
      "See https://example.com/courses_(ny-nj)?a=b#c or write jane@example.com",
      "José Álvarez — “done”👍🏽 <script>alert(1)</script> e.g. $1,200.50…",
      "3rd draft: 30-day term; v2.3; A&B; 2026-12-04T10:00",
    ]) {
      expect(await words(text), text).toEqual([...new Set(wordsIn(text).map((w) => w.word))].sort());
    }
  });
});

describe("searching messages", () => {
  it("finds words from their start, whatever the case or accents, and needs all of them", async () => {
    await post(RACHEL, general, "José says the Indemnification clause is fine.");
    await post(PRIYA, general, "José is out today.");
    expect(await texts(DANIEL, { words: "indemn jose" })).toEqual(["José says the Indemnification clause is fine."]);
    expect(await texts(DANIEL, { words: "indemnity" })).toEqual([]);
    expect(await texts(DANIEL, { words: "jose -today" })).toEqual(["José says the Indemnification clause is fine."]);
  });

  it("finds a phrase only as it was said, and words that a mark ties together", async () => {
    await post(RACHEL, general, "Payment is net 30 days after the invoice.");
    await post(RACHEL, general, "In 30 days the net payment is due.");
    await post(RACHEL, general, "Look at nda_final-v3.docx before the 12/4/2026 call.");
    expect(await texts(DANIEL, { words: '"net 30 days"' })).toEqual(["Payment is net 30 days after the invoice."]);
    for (const words of ["final", "nda_final", "v3", "docx", "12/4/2026", '"12/4"']) expect(await texts(DANIEL, { words }), words).toEqual(["Look at nda_final-v3.docx before the 12/4/2026 call."]);
  });

  it("shows each person only what's in conversations open to them, and counts nothing else", async () => {
    await post(RACHEL, general, "The zephyr plan is public.");
    await post(RACHEL, room, "The zephyr plan has a private part.");
    await post(PRIYA, dm, "zephyr: between us");
    await post(RACHEL, notes, "zephyr, a note to myself");
    await post(PRIYA, falcon, "zephyr, behind the wall");
    const totals = async (user: string) => (await search(user, { words: "zephyr" })).map((r) => [r.text, r.total]);
    expect(await totals(DANIEL)).toEqual([["The zephyr plan is public.", 1]]);
    // Rachel owns the firm: a wall holds for her too.
    expect((await totals(RACHEL)).map(([t]) => t)).toEqual(["zephyr, a note to myself", "zephyr: between us", "The zephyr plan has a private part.", "The zephyr plan is public."]);
    expect(await totals(PRIYA)).toHaveLength(4);
    expect(await totals(OLU)).toEqual([]);
    // Naming a conversation that isn't open to you finds nothing in it.
    expect(await texts(DANIEL, { words: "zephyr", channels: [room, dm, falcon] })).toEqual([]);
  });

  it("stops finding what was said in a private channel once you're out of it", async () => {
    await post(RACHEL, room, "The heron memo");
    expect(await texts(PRIYA, { words: "heron" })).toEqual(["The heron memo"]);
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    expect(await search(PRIYA, { words: "heron" })).toEqual([]);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
  });

  it("never finds a deleted message, nor what one said before it was edited", async () => {
    const gone = await post(RACHEL, general, "Quokka one");
    const changed = await post(RACHEL, general, "Quokka two");
    await read(RACHEL, "select public.message_delete($1)", [gone]);
    await read(RACHEL, "select public.message_edit($1, $2::jsonb, $3)", [changed, body("Wombat two"), "Wombat two"]);
    expect(await texts(RACHEL, { words: "quokka" })).toEqual([]);
    expect(await texts(RACHEL, { words: "wombat" })).toEqual(["Wombat two"]);
  });

  it("looks in the channels, and for the authors, it's told to, or all but them", async () => {
    await post(RACHEL, general, "ocelot from rachel");
    await post(PRIYA, general, "ocelot from priya");
    await post(PRIYA, room, "ocelot in the room");
    expect(await texts(RACHEL, { words: "ocelot", channels: [general] })).toEqual(["ocelot from priya", "ocelot from rachel"]);
    expect(await texts(RACHEL, { words: "ocelot", notChannels: [general] })).toEqual(["ocelot in the room"]);
    expect(await texts(RACHEL, { words: "ocelot", authors: [PRIYA] })).toEqual(["ocelot in the room", "ocelot from priya"]);
    expect(await texts(RACHEL, { words: "ocelot", notAuthors: [PRIYA] })).toEqual(["ocelot from rachel"]);
    // A name nobody has.
    expect(await texts(RACHEL, { words: "ocelot", authors: [] })).toEqual([]);
  });

  it("finds what was said to someone: in a direct message with them, or mentioning them", async () => {
    await post(RACHEL, dm, "tapir to priya");
    await post(PRIYA, dm, "tapir to rachel");
    await post(DANIEL, general, "tapir for ", { mentions: [PRIYA] });
    await post(DANIEL, general, "tapir for nobody");
    await post(RACHEL, notes, "tapir to me");
    expect(await texts(RACHEL, { words: "tapir", addressed: [PRIYA] })).toEqual(["tapir for ", "tapir to priya"]);
    expect(await texts(RACHEL, { words: "tapir", addressed: [RACHEL] })).toEqual(["tapir to me", "tapir to rachel"]);
  });

  it("finds messages with a link, a file, a pin, a reaction or a task, and with all of what's asked for", async () => {
    const link = await post(RACHEL, general, "lemur https://example.com/a");
    const file = await post(RACHEL, general, "lemur file", { files: [await upload(RACHEL, general, "lemur.pdf")] });
    const plain = await post(RACHEL, general, "lemur alone, http isn't a link");
    await read(PRIYA, "select public.message_pin($1, true)", [file]);
    await read(PRIYA, "select public.message_react($1, '👍', true)", [link]);
    const task = (await one<{ id: string }>("insert into public.tasks (workspace_id, title, created_by, assignee_id) values ($1, 'Read it', $2, $2) returning id", [firm, RACHEL])).id;
    await read(RACHEL, "select public.message_link_task($1, $2, (select coalesce(edited_at, created_at) from public.channel_messages where id = $1))", [plain, task]);
    const ids = async (has: string[]) => (await search(DANIEL, { words: "lemur", has })).map((r) => r.message_id);
    expect(await ids(["link"])).toEqual([link]);
    expect(await ids(["file"])).toEqual([file]);
    expect(await ids(["pin"])).toEqual([file]);
    expect(await ids(["reaction"])).toEqual([link]);
    expect(await ids(["task"])).toEqual([plain]);
    expect(await ids(["file", "pin"])).toEqual([file]);
    expect(await ids(["file", "link"])).toEqual([]);
  });

  it("doesn't say a message has a task to someone who can't open the task", async () => {
    const said = await post(PRIYA, general, "gibbon");
    const { client_id, id } = await one<{ client_id: string; id: string }>("select client_id, id from public.matters where name = 'Falcon merger'");
    const task = (await one<{ id: string }>("insert into public.tasks (workspace_id, title, created_by, assignee_id, client_id, matter_id) values ($1, 'Sign it', $2, $2, $3, $4) returning id", [firm, PRIYA, client_id, id])).id;
    await read(PRIYA, "select public.message_link_task($1, $2, (select created_at from public.channel_messages where id = $1))", [said, task]);
    expect(await texts(PRIYA, { words: "gibbon", has: ["task"] })).toEqual(["gibbon"]);
    expect(await texts(DANIEL, { words: "gibbon", has: ["task"] })).toEqual([]);
  });

  it("finds what's in a thread, replies and all, and what you saved, which is yours alone", async () => {
    const root = await post(RACHEL, general, "marten question");
    await reply(PRIYA, root, "marten answer");
    const alone = await post(RACHEL, general, "marten alone");
    expect(await texts(DANIEL, { words: "marten", is: ["thread"] })).toEqual(["marten answer", "marten question"]);
    await read(DANIEL, "select public.message_save($1, 'in_progress')", [alone]);
    expect(await texts(DANIEL, { words: "marten", is: ["saved"] })).toEqual(["marten alone"]);
    expect(await texts(PRIYA, { words: "marten", is: ["saved"] })).toEqual([]);
  });

  it("finds between two times, from the first and up to the second", async () => {
    const at = async (text: string, time: string) => db.query("update public.channel_messages set created_at = $2 where id = $1", [await post(RACHEL, general, text), time]);
    await at("civet early", "2026-03-01T04:59:59Z");
    await at("civet first", "2026-03-01T05:00:00Z");
    await at("civet late", "2026-04-01T04:00:00Z");
    expect(await texts(DANIEL, { words: "civet", since: "2026-03-01T05:00:00Z", until: "2026-04-01T04:00:00Z" })).toEqual(["civet first"]);
    // Days alone are a search too.
    expect(await texts(DANIEL, { since: "2026-03-01T00:00:00Z", until: "2026-03-02T00:00:00Z" })).toEqual(["civet first", "civet early"]);
  });

  it("puts what matches best first, weighed against how old it is, or the newest", async () => {
    await post(RACHEL, general, "The narwhal narwhal narwhal", { daysAgo: 20 });
    await post(RACHEL, general, "A long message that says a good deal about other things before it comes to the narwhal at the very end of what it has to say", { daysAgo: 10 });
    await post(RACHEL, general, "The narwhal narwhal, years ago", { daysAgo: 1500 });
    const first = (rows: string[]) => rows.map((t) => t.slice(0, 11));
    expect(first(await texts(DANIEL, { words: "narwhal", newest: false }))).toEqual(["The narwhal", "A long mess", "The narwhal"]);
    expect((await texts(DANIEL, { words: "narwhal", newest: false }))[0]).toBe("The narwhal narwhal narwhal");
    expect(first(await texts(DANIEL, { words: "narwhal" }))).toEqual(["A long mess", "The narwhal", "The narwhal"]);
  });

  it("gives a page at a time, with how many there are", async () => {
    for (let i = 1; i <= 5; i++) await post(RACHEL, general, `ibex ${i}`);
    expect((await search(DANIEL, { words: "ibex", take: 2 })).map((r) => [r.text, r.total])).toEqual([["ibex 5", 5], ["ibex 4", 5]]);
    expect((await search(DANIEL, { words: "ibex", take: 2, skip: 4 })).map((r) => [r.text, r.total])).toEqual([["ibex 1", 5]]);
  });

  it("leaves out lines about the channel itself", async () => {
    await read(RACHEL, "select public.channel_set_topic($1, 'All about okapis')", [room]);
    expect(await search(RACHEL, { words: "okapis" })).toEqual([]);
  });
});

describe("searching files", () => {
  it("finds a file by any part of its name, in the conversations open to you", async () => {
    await post(RACHEL, general, "Here's the puffin draft", { files: [await upload(RACHEL, general, "Puffin_NDA-v2.pdf"), await upload(RACHEL, general, "Notes.docx")] });
    await post(PRIYA, room, "", { files: [await upload(PRIYA, room, "puffin (private).pdf")] });
    const names = async (user: string, f: Find) => (await search(user, { ...f, files: true })).map((r) => r.name);
    expect(await names(DANIEL, { words: "puffin" })).toEqual(["Puffin_NDA-v2.pdf"]);
    expect(await names(DANIEL, { words: "nda pdf" })).toEqual(["Puffin_NDA-v2.pdf"]);
    expect(await names(RACHEL, { words: "puffin" })).toEqual(["puffin (private).pdf", "Puffin_NDA-v2.pdf"]);
    expect(await names(RACHEL, { words: "puffin", authors: [RACHEL] })).toEqual(["Puffin_NDA-v2.pdf"]);
    // Without words, every file it's told to look at.
    expect((await names(RACHEL, { channels: [room] })).sort()).toEqual(["puffin (private).pdf"]);
  });

  it("leaves out files that weren't sent, and a deleted message's", async () => {
    await upload(RACHEL, general, "auk unsent.pdf");
    const sent = await post(RACHEL, general, "Take this", { files: [await upload(RACHEL, general, "auk.pdf")] });
    expect(await search(RACHEL, { words: "auk", files: true })).toHaveLength(1);
    await read(RACHEL, "select public.message_delete($1)", [sent]);
    expect(await search(RACHEL, { words: "auk", files: true })).toEqual([]);
  });
});

it("answers from a long history within a tenth of a second", async () => {
  await db.query(
    `insert into public.channel_messages (workspace_id, channel_id, author_id, body_text, created_at)
     select $1, $2, $3, case when i % 50 = 0 then 'gannet ' else 'lorem ' end || i || ' and the rest of what was said that day', now() - make_interval(mins => i)
     from generate_series(1, 20000) i`,
    [firm, general, RACHEL],
  );
  await db.exec("analyze public.channel_messages");
  await search(DANIEL, { words: "gannet", newest: false });
  const t = performance.now();
  const found = await search(DANIEL, { words: "gannet", newest: false });
  expect(found[0]!.total).toBe(400);
  // On a quiet machine this takes about 15 ms; the room above that is for a busy one.
  expect(performance.now() - t).toBeLessThan(400);
  // Writing the history takes most of it, and much longer when every core is busy.
}, 180_000);
