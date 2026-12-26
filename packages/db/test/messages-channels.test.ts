import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 4: making channels, being in them, and looking after them. A wall holds for owners and admins too,
 * and nobody is told of a channel they can't open. Synthetic firm.
 *
 * Rachel owns the firm. Priya leads the walled Falcon matter; Dev is off that wall; Daniel is a paralegal, Mina is an
 * admin. Olu owns another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000f0d01";
const PRIYA = "00000000-0000-4000-8000-0000000f0d02";
const DEV = "00000000-0000-4000-8000-0000000f0d03";
const DANIEL = "00000000-0000-4000-8000-0000000f0d04";
const MINA = "00000000-0000-4000-8000-0000000f0d05";
const OLU = "00000000-0000-4000-8000-0000000f0d06";
const LEAVER = "00000000-0000-4000-8000-0000000f0d07";

let db: TestPg;
let firm: string;
let general: string;
let client: string;
let lease: { id: string; channel: string };
let falcon: { id: string; channel: string };

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
/** Why it was refused, as the person is told. */
const why = async (user: string, sql: string, params: unknown[] = []): Promise<string> => {
  try {
    await read(user, sql, params);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error("The write went through");
};

const create = async (user: string, name: string, { people = [] as string[], priv = false, about = null as string | null } = {}) =>
  (await read<{ id: string }>(user, "select public.channel_create($1, $2, $3, $4, $5::uuid[]) as id", [firm, name, about, priv, people]))[0]!.id;
const join = (user: string, ch: string) => read(user, "select public.channel_join($1)", [ch]);
const leave = (user: string, ch: string) => read(user, "select public.channel_leave($1)", [ch]);
const add = async (user: string, ch: string, people: string[]) => (await read<{ who: string[] }>(user, "select public.channel_add($1, $2::uuid[]) as who", [ch, people]))[0]!.who;
const remove = (user: string, ch: string, who: string) => read(user, "select public.channel_remove($1, $2)", [ch, who]);
const manage = (user: string, ch: string, who: string, on: boolean) => read(user, "select public.channel_set_manager($1, $2, $3)", [ch, who, on]);
const post = async (user: string, ch: string, text: string) =>
  (await read<{ id: string }>(user, "select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())", [ch, JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }), text]))[0]!.id;
const canRead = async (user: string, ch: string) => (await read<{ id: string }>(user, "select id from public.channels where id = $1", [ch])).length === 1;
/** Everyone in it, managers with a star, in the order they came. */
const people = async (ch: string) =>
  (await db.query<{ user_id: string; role: string }>("select user_id, role from public.channel_members where channel_id = $1 order by joined_at, user_id", [ch])).rows.map((m) => `${m.user_id}${m.role === "manager" ? "*" : ""}`);
/** What the channel said about itself. */
const lines = async (ch: string) =>
  (await db.query<{ kind: string; author_id: string | null; body_text: string; by: string | null }>("select kind, author_id, body_text, body ->> 'by' as by from public.channel_messages where channel_id = $1 and kind <> 'message' order by created_at, id", [ch])).rows.map((l) => [l.kind, l.author_id, l.body_text, l.by]);

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email, name] of [
    [RACHEL, "rachel.lee@haleortiz.example", "Rachel Lee"],
    [PRIYA, "priya.shah@haleortiz.example", "Priya Shah"],
    [DEV, "dev.patel@haleortiz.example", "Dev Patel"],
    [DANIEL, "daniel.kim@haleortiz.example", "Daniel Kim"],
    [MINA, "mina.cho@haleortiz.example", "Mina Cho"],
    [OLU, "olu.ade@brightline.example", "Olu Ade"],
    [LEAVER, "lee.novak@haleortiz.example", "Lee Novak"],
  ] as const) {
    await createUser(db, id, email);
    await db.query("update public.profiles set display_name = $2 where id = $1", [id, name]);
  }
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal'), ($1, $5, 'admin'), ($1, $6, 'staff')", [firm, PRIYA, DEV, DANIEL, MINA, LEAVER]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).id;
  client = (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Corp', 'client', $2) returning id", [firm, RACHEL])).id;
  const matter = async (name: string, access: string) => {
    const { id } = await one<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, name, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, $3, $4, 'open', $5, $5, 'cleared', now(), 'signed') returning id",
      [firm, client, name, access, PRIYA],
    );
    return { id, channel: (await one<{ id: string }>("select id from public.channels where matter_id = $1", [id])).id };
  };
  lease = await matter("Office lease", "open");
  falcon = await matter("Falcon", "walled");
  await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $3) on conflict do nothing", [falcon.id, firm, PRIYA]);
});

describe("making a channel", () => {
  it("belongs to whoever made it, with the people they added", async () => {
    const ch = await create(DANIEL, "Vendor NDAs", { people: [PRIYA, DEV, DANIEL], about: " Terms we accept. " });
    expect(await one("select kind, name, description, created_by from public.channels where id = $1", [ch])).toEqual({ kind: "open", name: "vendor-ndas", description: "Terms we accept.", created_by: DANIEL });
    expect((await people(ch)).toSorted()).toEqual([PRIYA, DEV, `${DANIEL}*`].toSorted());
    expect(await lines(ch)).toEqual([
      ["joined", PRIYA, "was added by Daniel Kim", DANIEL],
      ["joined", DEV, "was added by Daniel Kim", DANIEL],
    ]);
    // What was said before someone came doesn't wait for them.
    expect((await read<{ unread_count: number }>(PRIYA, "select unread_count from public.channel_sidebar where channel_id = $1", [ch]))[0]!.unread_count).toBe(0);
  });

  it("needs a name nobody they can see has taken", async () => {
    await create(DANIEL, "billing");
    expect(await why(DEV, "select public.channel_create($1, 'Billing!', null, false, null)", [firm])).toBe("There's already a channel called #billing.");
    expect(await why(DEV, "select public.channel_create($1, 'Billing', null, true, null)", [firm])).toBe("There's already a channel called #billing.");
    expect(await why(DEV, "select public.channel_create($1, ' !? ', null, false, null)", [firm])).toContain("Give the channel a name");
    expect(await why(DEV, "select public.channel_create($1, 'long', $2, false, null)", [firm, "x".repeat(251)])).toContain("up to 250 characters");
    expect(await why(OLU, "select public.channel_create($1, 'spy', null, false, null)", [firm])).toContain("not a member");
  });

  it("doesn't say that a private channel, or a walled matter, has the name", async () => {
    await create(PRIYA, "settlement", { priv: true });
    expect(await why(PRIYA, "select public.channel_create($1, 'settlement', null, false, null)", [firm])).toContain("#settlement");
    await create(DEV, "settlement");
    expect(await why(PRIYA, "select public.channel_create($1, 'falcon', null, true, null)", [firm])).toContain("#falcon");
    await create(DEV, "falcon");
    // Two public channels still can't share one.
    await expect(db.query("insert into public.channels (workspace_id, kind, name) values ($1, 'open', 'settlement')", [firm])).rejects.toMatchObject({ code: "23505" });
  });
});

describe("finding a channel", () => {
  type Found = { id: string; name: string; kind: string; about: string | null; record: string | null; members: number | null; joined: boolean; archived: boolean };
  const find = (user: string, words = "", show = "all", after: { name: string; id: string } | null = null, most = 50) =>
    read<Found>(user, "select * from public.channel_find($1, $2, $3, $4, $5, $6)", [firm, words, show, after?.name ?? null, after?.id ?? null, most]);
  const names = async (...args: Parameters<typeof find>) => (await find(...args)).map((c) => c.name);

  it("says what each is, and who's in the ones people made", async () => {
    const ch = await create(PRIYA, "moot-court", { people: [DEV], about: "Practice on Thursdays." });
    expect((await find(DEV, "moot"))[0]).toEqual({ id: ch, name: "moot-court", kind: "open", about: "Practice on Thursdays.", record: null, members: 2, joined: true, archived: false });
    expect((await find(DANIEL, "moot"))[0]).toMatchObject({ joined: false });
    // A record's channel says whose it is, and not how many are in it: it's open to whoever may open the record.
    const [record] = (await find(RACHEL, "lease")).filter((c) => c.id === lease.channel);
    expect(record).toMatchObject({ kind: "matter", members: null });
    expect(record!.record).toMatch(/lease/i);
  });

  it("looks in names first, then in what they're about and whose they are", async () => {
    await create(PRIYA, "hearing-prep");
    await create(PRIYA, "the-hearing-room", { about: "Booking it." });
    await create(PRIYA, "bookings", { about: "Rooms, and the hearing calendar." });
    expect(await names(PRIYA, "Hearing")).toEqual(["hearing-prep", "bookings", "the-hearing-room"]);
    expect(await names(PRIYA, "#hearing prep")).toEqual(["hearing-prep"]);
    // Nothing typed is a pattern.
    expect(await names(PRIYA, "%")).toEqual([]);
  });

  it("goes a few at a time, in the same order", async () => {
    const all = await find(PRIYA);
    expect(all.length).toBeGreaterThan(4);
    const some: Found[] = [];
    for (let last: Found | null = null; ; last = some.at(-1)!) {
      const page = await find(PRIYA, "", "all", last, 3);
      if (!page.length) break;
      some.push(...page);
    }
    expect(some).toEqual(all);
    const hearing = await find(PRIYA, "hearing");
    expect(await names(PRIYA, "hearing", "all", hearing[0]!)).toEqual(hearing.slice(1).map((c) => c.name));
  });

  it("keeps to one kind, yours, or the archived ones", async () => {
    expect(new Set((await find(PRIYA, "", "matters")).map((c) => c.kind))).toEqual(new Set(["matter"]));
    expect(new Set((await find(PRIYA, "", "clients")).map((c) => c.kind))).toEqual(new Set(["client"]));
    expect((await find(PRIYA, "", "team")).every((c) => ["general", "open", "private"].includes(c.kind))).toBe(true);
    expect((await find(DEV, "", "mine")).every((c) => c.joined)).toBe(true);
    const old = await create(PRIYA, "moot-2025");
    await read(PRIYA, "select public.channel_archive($1, true)", [old]);
    expect(await names(DEV, "moot")).toEqual(["moot-court"]);
    expect(await names(DEV, "moot", "archived")).toEqual(["moot-2025"]);
  });

  it("never finds a private channel for someone who isn't in it, a walled matter's, or another firm's", async () => {
    await create(PRIYA, "falcon-strategy", { priv: true });
    const kinds = async (user: string) => (await find(user, "falcon")).map((c) => c.kind).toSorted();
    // The public one is Dev's own, from before.
    expect(await kinds(PRIYA)).toEqual(["matter", "open", "private"]);
    expect(await kinds(DEV)).toEqual(["open"]);
    // The firm's owner is off the wall too, and isn't in the private one.
    expect(await kinds(RACHEL)).toEqual(["open"]);
    expect(await why(OLU, "select * from public.channel_find($1, '', 'all')", [firm])).toBe("not a member of this firm");
  });
});

describe("coming and going", () => {
  it("joins a public channel, and leaves it with its threads", async () => {
    const ch = await create(DANIEL, "research");
    const root = await post(DANIEL, ch, "Who has the 2019 brief?");
    await join(DEV, ch);
    await join(DEV, ch);
    await read(DEV, "select public.message_reply($1, '{\"type\":\"doc\",\"content\":[]}'::jsonb, 'I do', gen_random_uuid(), null, false)", [root]);
    expect((await db.query("select 1 from public.thread_follows where user_id = $1 and parent_id = $2", [DEV, root])).rows).toHaveLength(1);
    await leave(DEV, ch);
    await leave(DEV, ch);
    expect(await people(ch)).toEqual([`${DANIEL}*`]);
    expect((await db.query("select 1 from public.thread_follows where user_id = $1 and parent_id = $2", [DEV, root])).rows).toHaveLength(0);
    expect(await lines(ch)).toEqual([
      ["joined", DEV, "joined", null],
      ["left", DEV, "left", null],
    ]);
    // A public channel is still there to read.
    expect(await canRead(DEV, ch)).toBe(true);
  });

  it("can't join a private channel, or learn that it's there", async () => {
    const ch = await create(PRIYA, "partners", { priv: true });
    for (const user of [DEV, RACHEL, MINA]) {
      expect(await canRead(user, ch)).toBe(false);
      expect(await why(user, "select public.channel_join($1)", [ch])).toBe("That channel isn't open to you.");
    }
    expect(await why(DEV, "select public.channel_join($1)", [falcon.channel])).toBe("That channel isn't open to you.");
  });

  it("closes a private channel to someone who leaves it", async () => {
    const ch = await create(PRIYA, "deal-room", { priv: true, people: [DEV] });
    const said = await post(PRIYA, ch, "The number is 40.");
    expect(await canRead(DEV, ch)).toBe(true);
    await leave(DEV, ch);
    expect(await canRead(DEV, ch)).toBe(false);
    expect(await read(DEV, "select 1 from public.channel_messages where id = $1", [said])).toHaveLength(0);
    expect(await why(DEV, "select public.channel_join($1)", [ch])).toBe("That channel isn't open to you.");
  });

  it("always has a manager, and is archived when nobody is left in a private one", async () => {
    const ch = await create(PRIYA, "hiring", { priv: true, people: [DEV, DANIEL] });
    await db.query("update public.channel_members set joined_at = now() + interval '1 minute' where channel_id = $1 and user_id = $2", [ch, DEV]);
    await leave(PRIYA, ch);
    expect((await people(ch)).toSorted()).toEqual([`${DANIEL}*`, DEV].toSorted());
    await leave(DANIEL, ch);
    expect(await people(ch)).toEqual([`${DEV}*`]);
    await leave(DEV, ch);
    expect((await one<{ archived_at: string | null }>("select archived_at from public.channels where id = $1", [ch])).archived_at).not.toBeNull();
    // An empty public one waits for whoever comes next.
    const open = await create(DANIEL, "lunch");
    await leave(DANIEL, open);
    expect((await one<{ archived_at: string | null }>("select archived_at from public.channels where id = $1", [open])).archived_at).toBeNull();
  });

  it("passes on to someone else when its manager leaves the firm", async () => {
    const ch = await create(LEAVER, "wellness", { people: [DEV] });
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEAVER]);
    expect(await people(ch)).toEqual([`${DEV}*`]);
  });

  it("keeps everyone in #firm-general, and has nothing to do with direct messages", async () => {
    expect(await why(DEV, "select public.channel_leave($1)", [general])).toBe("Everyone in the firm is in #firm-general.");
    expect(await why(RACHEL, "select public.channel_remove($1, $2)", [general, DEV])).toBe("Everyone in the firm is in #firm-general.");
    const [dm] = await read<{ id: string }>(DEV, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [PRIYA]]);
    for (const sql of ["select public.channel_leave($1)", "select public.channel_join($1)", "select public.channel_archive($1, true)"]) expect(await why(DEV, sql, [dm!.id])).toContain("not direct messages");
  });
});

describe("adding and removing people", () => {
  it("is anyone in the channel's to do, and only colleagues can be added", async () => {
    const ch = await create(DANIEL, "exhibits");
    expect(await why(DEV, "select public.channel_add($1, $2::uuid[])", [ch, [PRIYA]])).toBe("Join the channel to add people to it.");
    await join(DEV, ch);
    expect(await add(DEV, ch, [PRIYA, DANIEL])).toEqual([PRIYA]);
    expect(await why(DEV, "select public.channel_add($1, $2::uuid[])", [ch, [OLU]])).toBe("Only people in your firm can be added.");
    // An owner looks after it without being in it.
    expect(await add(RACHEL, ch, [MINA])).toEqual([MINA]);
    expect(await people(ch)).not.toContain(RACHEL);
  });

  it("takes only people who can open the record into its channel", async () => {
    expect(await add(PRIYA, lease.channel, [DEV])).toEqual([DEV]);
    expect(await why(PRIYA, "select public.channel_add($1, $2::uuid[])", [falcon.channel, [DEV]])).toBe("Only people who can open this matter can be in its channel.");
    expect(await people(falcon.channel)).toEqual([PRIYA]);
  });

  it("removes someone everywhere at once, when a manager, an owner or an admin does it", async () => {
    const ch = await create(PRIYA, "sanctions", { priv: true, people: [DEV, DANIEL] });
    const root = await post(DEV, ch, "Draft attached");
    await read(DANIEL, "select public.message_save($1, 'in_progress')", [root]);
    expect(await why(DANIEL, "select public.channel_remove($1, $2)", [ch, DEV])).toBe("Only the people who manage this channel can do that.");
    // An owner who isn't in a private channel can't open it, so they can't manage it either.
    expect(await why(RACHEL, "select public.channel_remove($1, $2)", [ch, DEV])).toBe("That channel isn't open to you.");
    await remove(PRIYA, ch, DANIEL);
    expect(await canRead(DANIEL, ch)).toBe(false);
    expect(await read(DANIEL, "select 1 from public.saved_messages where message_id = $1", [root])).toHaveLength(0);
    expect(await read(DANIEL, "select 1 from public.message_search($1, false, 'draft', null, null, null, null, null, null, null, null, null, true, 20, 0)", [firm])).toHaveLength(0);
    expect((await lines(ch)).at(-1)).toEqual(["left", DANIEL, "was removed by Priya Shah", PRIYA]);
  });
});

describe("looking after a channel", () => {
  it("is shared by its managers, and never by nobody", async () => {
    const ch = await create(DANIEL, "docket", { people: [DEV] });
    expect(await why(DEV, "select public.channel_set_manager($1, $2, true)", [ch, DEV])).toContain("Only the people who manage");
    expect(await why(DANIEL, "select public.channel_set_manager($1, $2, false)", [ch, DANIEL])).toContain("Choose someone else first");
    expect(await why(DANIEL, "select public.channel_set_manager($1, $2, true)", [ch, MINA])).toBe("They aren't in this channel.");
    await manage(DANIEL, ch, DEV, true);
    await manage(DEV, ch, DANIEL, false);
    expect((await people(ch)).toSorted()).toEqual([DANIEL, `${DEV}*`].toSorted());
    expect(await why(RACHEL, "select public.channel_set_manager($1, $2, true)", [lease.channel, PRIYA])).toBe("Owners and admins manage this channel.");
  });

  it("is news to their open page when they're added, made a manager or not, and removed, and to nobody else's", async () => {
    const mark = async (user: string) => (await read<{ mark: string }>(user, "select private.my_channels_mark($1) as mark", [firm]))[0]!.mark;
    const ch = await create(DANIEL, "court-runs");
    const [others, seen] = [await mark(PRIYA), [await mark(DEV)]];
    for (const change of [() => add(DANIEL, ch, [DEV]), () => manage(DANIEL, ch, DEV, true), () => manage(DANIEL, ch, DEV, false), () => remove(DANIEL, ch, DEV)]) {
      await change();
      seen.push(await mark(DEV));
      expect(seen.at(-1)).not.toBe(seen.at(-2));
    }
    expect(await mark(PRIYA)).toBe(others);
  });

  it("renames it, and says so", async () => {
    const ch = await create(DANIEL, "motions");
    await join(DEV, ch);
    expect(await why(DEV, "select public.channel_rename($1, 'briefs')", [ch])).toContain("Only the people who manage");
    expect(await why(DANIEL, "select public.channel_rename($1, 'Docket')", [ch])).toBe("There's already a channel called #docket.");
    expect(await read(DANIEL, "select public.channel_rename($1, 'Motions & briefs') as name", [ch])).toEqual([{ name: "motions-briefs" }]);
    await read(DANIEL, "select public.channel_rename($1, 'motions-briefs')", [ch]);
    expect((await lines(ch)).slice(1)).toEqual([["renamed", DANIEL, "renamed the channel from #motions to #motions-briefs", null]]);
    expect(await why(RACHEL, "select public.channel_rename($1, 'everyone')", [general])).toBe("#firm-general keeps its name.");
    expect(await why(RACHEL, "select public.channel_rename($1, 'lease')", [lease.channel])).toContain("Rename the matter and the channel follows.");
  });

  it("lets anyone in the conversation set the topic and the description, in their own name", async () => {
    const ch = await create(DANIEL, "holidays");
    await read(DEV, "select public.channel_set_topic($1, 'Who covers the 26th?')", [ch]);
    await read(DEV, "select public.channel_describe($1, 'Days off, and who covers.')", [ch]);
    await read(DEV, "select public.channel_describe($1, 'Days off, and who covers.')", [ch]);
    await read(DEV, "select public.channel_describe($1, '')", [ch]);
    expect(await lines(ch)).toEqual([
      ["topic", DEV, "set the topic: Who covers the 26th?", null],
      ["described", DEV, "set the description: Days off, and who covers.", null],
      ["described", DEV, "cleared the description", null],
    ]);
  });

  it("makes a public channel private for good, for those in it", async () => {
    const ch = await create(DANIEL, "compensation", { people: [DEV] });
    expect(await why(DEV, "select public.channel_make_private($1)", [ch])).toContain("Only the people who manage");
    expect(await why(RACHEL, "select public.channel_make_private($1)", [ch])).toContain("Join the channel first.");
    await read(DANIEL, "select public.channel_make_private($1)", [ch]);
    expect([await canRead(DEV, ch), await canRead(MINA, ch), await canRead(RACHEL, ch)]).toEqual([true, false, false]);
    expect((await lines(ch)).at(-1)).toEqual(["made_private", DANIEL, "made this channel private", null]);
    expect(await why(PRIYA, "select public.channel_make_private($1)", [falcon.channel])).toContain("Only the people who manage");
    expect(await why(RACHEL, "select public.channel_make_private($1)", [lease.channel])).toBe("Whoever can open the matter can open its channel.");
    expect(await why(RACHEL, "select public.channel_make_private($1)", [general])).toContain("Everyone in the firm");
  });

  it("archives it and brings it back", async () => {
    const ch = await create(DANIEL, "old-project", { people: [DEV] });
    expect(await why(DEV, "select public.channel_archive($1, true)", [ch])).toContain("Only the people who manage");
    await read(DANIEL, "select public.channel_archive($1, true)", [ch]);
    expect(await why(DEV, "select public.message_post($1, '{\"type\":\"doc\",\"content\":[]}'::jsonb, 'hi', gen_random_uuid())", [ch])).toBe("This channel is archived.");
    expect(await why(MINA, "select public.channel_join($1)", [ch])).toBe("This channel is archived.");
    expect(await why(DEV, "select public.channel_add($1, $2::uuid[])", [ch, [MINA]])).toBe("This channel is archived.");
    await read(MINA, "select public.channel_archive($1, false)", [ch]);
    await post(DEV, ch, "Back again");
    expect((await lines(ch)).slice(1).map((l) => l.slice(0, 3))).toEqual([
      ["archived", DANIEL, "archived this channel"],
      ["unarchived", MINA, "unarchived this channel"],
    ]);
    expect(await why(RACHEL, "select public.channel_archive($1, true)", [general])).toBe("#firm-general can't be archived.");
    expect(await why(RACHEL, "select public.channel_archive($1, true)", [lease.channel])).toBe("This channel is archived when its matter is closed.");
  });

  it("goes by the private channels' limit from a day after it's made private", async () => {
    const ch = await create(DANIEL, "wind-down", { people: [DEV] });
    const old = await post(DANIEL, ch, "Said long ago");
    await db.query("update public.channel_messages set created_at = now() - interval '100 days' where id = $1", [old]);
    await read(RACHEL, "select public.message_set_retention($1, 'private', 30)", [firm]);
    await db.query("update public.retention_rules set starts_at = now() - interval '1 minute' where workspace_id = $1", [firm]);
    const swept = async () => (await one<{ n: number }>("select public.message_sweep() as n")).n;
    expect(await swept()).toBe(0);
    await read(DANIEL, "select public.channel_make_private($1)", [ch]);
    expect(await swept()).toBe(0);
    await db.query("update public.channel_messages set created_at = created_at - interval '25 hours' where channel_id = $1 and kind = 'made_private'", [ch]);
    expect(await swept()).toBe(1);
    await read(RACHEL, "select public.message_set_retention($1, 'private', null)", [firm]);
  });

  it("holds a wall against owners and admins", async () => {
    for (const user of [RACHEL, MINA, DEV])
      for (const sql of ["select public.channel_archive($1, true)", "select public.channel_describe($1, 'x')", "select public.channel_add($1, '{}')", "select public.channel_set_muted($1, true)"]) {
        expect(await why(user, sql, [falcon.channel])).toContain("isn't open to you");
      }
  });
});

describe("a record's channel", () => {
  it("has the matter's team in it from when they're added, without a word", async () => {
    const before = await lines(falcon.channel);
    await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [falcon.id, firm, DANIEL, PRIYA]);
    expect((await people(falcon.channel)).toSorted()).toEqual([PRIYA, DANIEL].toSorted());
    expect(await lines(falcon.channel)).toEqual(before);
  });

  it("knows who can open it, asking as each of them", async () => {
    const [r] = await read<{ who: string[] }>(PRIYA, "select private.channel_readers($1, $2::uuid[]) as who", [falcon.channel, [RACHEL, PRIYA, DEV, DANIEL, MINA, OLU]]);
    expect(r!.who.toSorted()).toEqual([PRIYA, DANIEL].toSorted());
    // And only says so to someone who can open it, who is still themselves after.
    expect(await read(DEV, "select private.channel_readers($1, $2::uuid[]) as who", [falcon.channel, [PRIYA]])).toEqual([{ who: [] }]);
    const [self] = await asUser(PRIYA, async (tx) => {
      await tx.query("select private.channel_readers($1, $2::uuid[])", [falcon.channel, [DEV]]);
      return (await tx.query<{ me: string }>("select auth.uid() as me")).rows;
    });
    expect(self!.me).toBe(PRIYA);
  });

  it("has its record's name, and doesn't give away that one some can't open has it", async () => {
    await create(PRIYA, "project-heron", { priv: true });
    const walled = await one<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, name, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, 'Osprey', 'walled', 'open', $3, $3, 'cleared', now(), 'signed') returning id",
      [firm, client, PRIYA],
    );
    const named = async (column: string, id: string) => (await one<{ name: string }>(`select name from public.channels where ${column} = $1`, [id])).name;
    const lead = async (name: string) => (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'lead', $3) returning id", [firm, name, RACHEL])).id;
    const heron = await lead("Project Heron");
    expect(await named("client_id", heron)).toBe("project-heron");
    expect(await named("matter_id", walled.id)).toBe("osprey");
    expect(await named("client_id", await lead("Osprey"))).toBe("osprey");
    // The firm can open this one, so the next is told apart from it, a renamed one too.
    expect(await named("client_id", await lead("Project-Heron"))).toBe("project-heron-2");
    const other = await lead("Egret");
    await db.query("update public.clients set name = 'Project: Heron' where id = $1", [other]);
    expect(await named("client_id", other)).toBe("project-heron-3");
  });

  it("follows its record's name, in the name of whoever changed it", async () => {
    await read(PRIYA, "update public.matters set name = 'Office lease renewal' where id = $1", [lease.id]);
    expect((await lines(lease.channel)).at(-1)).toEqual(["renamed", PRIYA, "renamed the channel from #office-lease to #office-lease-renewal", null]);
  });

  it("closes with its matter and opens with it again, moved from stage to stage", async () => {
    const { id: matter } = await one<{ id: string }>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Sublease', 'open', $3, $3) returning id", [firm, client, PRIYA]);
    const { id: ch } = await one<{ id: string }>("select id from public.channels where matter_id = $1", [matter]);
    const stage = async (name: string) =>
      (await one<{ id: string }>("select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.name = $2", [firm, name])).id;
    const [lead, closed] = [await stage("New lead"), await stage("Closed")];
    expect(await read(PRIYA, "select public.move_matter($1, $2, $3) as answer", [matter, closed, lead])).toEqual([{ answer: { moved: true } }]);
    expect(await why(PRIYA, "select public.message_post($1, '{\"type\":\"doc\",\"content\":[]}'::jsonb, 'hi', gen_random_uuid())", [ch])).toBe("This channel is archived.");
    expect(await read(PRIYA, "select public.move_matter($1, $2, $3) as answer", [matter, lead, closed])).toEqual([{ answer: { moved: true } }]);
    await post(PRIYA, ch, "Open again");
    expect((await lines(ch)).map(([kind]) => kind)).toEqual(["archived", "unarchived"]);
  });
});

describe("a colleague who joins the firm", () => {
  it("is announced in #firm-general once anything has been said there", async () => {
    const newbie = "00000000-0000-4000-8000-0000000f0d08";
    await createUser(db, newbie, "nina.ross@haleortiz.example");
    expect((await lines(general)).filter(([kind]) => kind === "joined")).toEqual([]);
    await post(RACHEL, general, "Welcome Nina today!");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [firm, newbie]);
    expect((await lines(general)).at(-1)).toEqual(["joined", newbie, "joined", null]);
  });
});
