import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 1, task 1: channels, members, messages, their edit history and mentions. Hale & Ortiz
 * LLP is synthetic; every name is invented.
 *
 * Rachel owns the firm. Priya leads the walled Falcon matter; Dev is an attorney off the wall; Daniel is a
 * paralegal. Olu owns another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000d0a01";
const PRIYA = "00000000-0000-4000-8000-0000000d0a02";
const DEV = "00000000-0000-4000-8000-0000000d0a03";
const DANIEL = "00000000-0000-4000-8000-0000000d0a04";
const OLU = "00000000-0000-4000-8000-0000000d0a05";
const NEWBIE = "00000000-0000-4000-8000-0000000d0a06";

let db: TestPg;
let firm: string;
let other: string;
let acme: string;
let vendorNda: string;
let falcon: string;
let general: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<string | undefined> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return (err as { code?: string }).code;
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

/** A ProseMirror body of one paragraph: text, then any mentions. */
function body(text: string, mentions: string[] = []) {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text }, ...mentions.map((m) => ({ type: "mention", attrs: { id: m, label: m } }))],
      },
    ],
  };
}

/** Runs as a member and commits, so later steps see the writes. */
const asUser = <T>(_db: TestPg, user: string, fn: (tx: TestTx) => Promise<T>) =>
  _db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await actAs(tx, user);
    return fn(tx);
  });

const UNDO = Symbol("undo");
/** Runs as the database owner and undoes everything afterwards; assertion failures still fail the test. */
async function undone(fn: (tx: TestTx) => Promise<void>) {
  await db
    .transaction(async (tx) => {
      await fn(tx);
      throw UNDO;
    })
    .catch((err) => {
      if (err !== UNDO) throw err;
    });
}

let seq = 0;
const nextId = () => `00000000-0000-4000-9000-${(++seq).toString().padStart(12, "0")}`;

async function post(tx: TestTx, channel: string, text: string, mentions: string[] = [], clientMsgId = nextId()) {
  return one<{ id: string; author_id: string; created_at: string }>(
    "select * from public.message_post($1, $2::jsonb, $3, $4)",
    [channel, JSON.stringify(body(text, mentions)), text, clientMsgId],
    tx,
  );
}

const channelOf = (tx: TestTx | TestPg, column: "client_id" | "matter_id", rec: string) =>
  one<{ id: string; name: string; archived_at: string | null }>(`select id, name, archived_at from public.channels where ${column} = $1`, [rec], tx);
const membersOf = async (tx: TestTx | TestPg, channel: string) =>
  (await tx.query<{ user_id: string }>("select user_id from public.channel_members where channel_id = $1 order by user_id", [channel])).rows.map(
    (r) => r.user_id,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, DANIEL, "daniel.kim@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  await createUser(db, NEWBIE, "nina.ross@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')",
    [firm, PRIYA, DEV, DANIEL],
  );
  other = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).id;

  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Corp', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  vendorNda = await id(
    "insert into public.matters (workspace_id, client_id, name, number, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, 'Vendor NDA', '1001.013', 'open', 'open', $3, $3, 'cleared', now(), 'signed') returning id",
    [firm, acme, RACHEL],
  );
  const falconClient = await id(
    "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id",
    [firm, RACHEL],
  );
  falcon = await id(
    "insert into public.matters (workspace_id, client_id, name, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, 'Falcon acquisition', 'walled', 'open', $3, $3, 'cleared', now(), 'signed') returning id",
    [firm, falconClient, PRIYA],
  );
}, 60_000);

describe("channels", () => {
  it("every firm has #firm-general with all its members, and a new member joins it", async () => {
    const g = await one<{ name: string }>("select name from public.channels where id = $1", [general]);
    expect(g.name).toBe("firm-general");
    expect(await membersOf(db, general)).toEqual([RACHEL, PRIYA, DEV, DANIEL].sort());
    await undone(async (tx) => {
      await tx.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, NEWBIE]);
      expect(await membersOf(tx, general)).toContain(NEWBIE);
    });
    const otherGeneral = await one<{ n: number }>("select count(*)::int as n from public.channels where workspace_id = $1 and kind = 'general'", [other]);
    expect(otherGeneral.n).toBe(1);
  });

  it("creating a client or a matter opens its channel with its attorneys as members, and every existing client and matter has one", async () => {
    const acmeChannel = await channelOf(db, "client_id", acme);
    expect(acmeChannel.name).toBe("acme-corp");
    expect(await membersOf(db, acmeChannel.id)).toEqual([RACHEL]);
    const nda = await channelOf(db, "matter_id", vendorNda);
    expect(nda.name).toBe("vendor-nda");
    expect(await membersOf(db, nda.id)).toEqual([RACHEL]);
    const f = await channelOf(db, "matter_id", falcon);
    expect(await membersOf(db, f.id)).toEqual([PRIYA]);
    const missing = await one<{ n: number }>(
      `select (select count(*) from public.clients x where not exists (select 1 from public.channels c where c.client_id = x.id))
            + (select count(*) from public.matters x where not exists (select 1 from public.channels c where c.matter_id = x.id)) as n`,
    );
    expect(Number(missing.n)).toBe(0);
  });

  it("a taken channel name gets the matter number, and a rename follows the record", async () => {
    await undone(async (tx) => {
      const second = await id(
        "insert into public.matters (workspace_id, client_id, name, number, access, created_by) values ($1, $2, 'Vendor NDA', '1001.014', 'open', $3) returning id",
        [firm, acme, RACHEL],
        tx,
      );
      expect((await channelOf(tx, "matter_id", second)).name).toBe("vendor-nda-1001-014");
      await tx.query("update public.matters set name = 'Smith v. Jones (NY)' where id = $1", [second]);
      expect((await channelOf(tx, "matter_id", second)).name).toBe("smith-v-jones-ny");
    });
  });

  it("closing a matter archives its channel and reopening unarchives it; an archived channel refuses new messages", async () => {
    await undone(async (tx) => {
      await tx.query("update public.matters set status = 'closed' where id = $1", [vendorNda]);
      const nda = await channelOf(tx, "matter_id", vendorNda);
      expect(nda.archived_at).not.toBeNull();
      await actAs(tx, RACHEL);
      await tx.query("set local role authenticated");
      expect(await refused(tx, () => post(tx, nda.id, "Still here?"))).toBe("42501");
      await tx.query("reset role");
      await tx.query("update public.matters set status = 'open' where id = $1", [vendorNda]);
      expect((await channelOf(tx, "matter_id", vendorNda)).archived_at).toBeNull();
      const lines = await tx.query<{ kind: string }>("select kind from public.channel_messages where channel_id = $1 order by created_at", [nda.id]);
      expect(lines.rows.map((r) => r.kind)).toEqual(["archived", "unarchived"]);
    });
  });
});

describe("reading", () => {
  it("members read the firm's public channels, and another firm reads none", async () => {
    const nda = await channelOf(db, "matter_id", vendorNda);
    await asUser(db, DANIEL, async (tx) => {
      const ids = (await tx.query<{ id: string }>("select id from public.channels")).rows.map((r) => r.id);
      expect(ids).toContain(general);
      expect(ids).toContain(nda.id);
    });
    await asUser(db, OLU, async (tx) => {
      const ids = (await tx.query<{ id: string; workspace_id: string }>("select id, workspace_id from public.channels")).rows;
      expect(ids.every((r) => r.workspace_id === other)).toBe(true);
    });
  });

  it("a walled matter's channel stays with its team", async () => {
    const f = await channelOf(db, "matter_id", falcon);
    await asUser(db, PRIYA, async (tx) => {
      await post(tx, f.id, "Falcon diligence call at 3.");
    });
    await asUser(db, DEV, async (tx) => {
      expect((await tx.query("select 1 from public.channels where id = $1", [f.id])).rows).toHaveLength(0);
      expect((await tx.query("select 1 from public.channel_messages where channel_id = $1", [f.id])).rows).toHaveLength(0);
      expect(await refused(tx, () => post(tx, f.id, "Can I see this?"))).toBe("42501");
    });
  });

  it("private channels and direct messages are readable by their members only, through tables and views alike", async () => {
    const dm = await id("insert into public.channels (workspace_id, kind, dm_key, created_by) values ($1, 'dm', $2, $3) returning id", [
      firm,
      [RACHEL, PRIYA].sort().join(":"),
      RACHEL,
    ]);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [dm, firm, RACHEL, PRIYA]);
    const secret = await id("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'partners', $2) returning id", [
      firm,
      RACHEL,
    ]);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [secret, firm, RACHEL]);
    await asUser(db, RACHEL, (tx) => post(tx, dm, "Can you take 5.1?", [PRIYA]));
    await asUser(db, RACHEL, (tx) => post(tx, secret, "Comp review next week."));

    await asUser(db, DANIEL, async (tx) => {
      for (const ch of [dm, secret]) {
        expect((await tx.query("select 1 from public.channels where id = $1", [ch])).rows).toHaveLength(0);
        expect((await tx.query("select 1 from public.channel_members where channel_id = $1", [ch])).rows).toHaveLength(0);
        expect((await tx.query("select 1 from public.channel_messages where channel_id = $1", [ch])).rows).toHaveLength(0);
        expect((await tx.query("select 1 from public.message_mentions where channel_id = $1", [ch])).rows).toHaveLength(0);
        expect((await tx.query("select 1 from public.channel_sidebar where channel_id = $1", [ch])).rows).toHaveLength(0);
      }
      expect(await refused(tx, () => post(tx, secret, "Hello?"))).toBe("42501");
    });
    await asUser(db, PRIYA, async (tx) => {
      const row = await one<{ unread_count: number; mention_count: number; dm_members: string[] }>(
        "select unread_count, mention_count, dm_members from public.channel_sidebar where channel_id = $1",
        [dm],
        tx,
      );
      expect(row).toMatchObject({ unread_count: 1, mention_count: 1, dm_members: [RACHEL] });
    });
  });

  it("a direct message can't be tied to a client or a matter", async () => {
    await undone(async (tx) => {
      for (const [col, rec] of [
        ["client_id", acme],
        ["matter_id", vendorNda],
      ] as const) {
        for (const kind of ["dm", "group_dm"]) {
          expect(
            await refused(tx, () =>
              tx.query(`insert into public.channels (workspace_id, kind, dm_key, ${col}, created_by) values ($1, $2, $3, $4, $5)`, [
                firm,
                kind,
                `${kind}-${col}`,
                rec,
                RACHEL,
              ]),
            ),
          ).toBe("23514");
        }
      }
    });
  });

  it("removing someone from a private channel hides its messages, mentions and sidebar row from them at once", async () => {
    const room = await id("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [
      firm,
      RACHEL,
    ]);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [room, firm, RACHEL, DEV]);
    await asUser(db, RACHEL, (tx) => post(tx, room, "Witness list attached.", [DEV]));
    const sees = (user: string) =>
      asUser(db, user, async (tx) =>
        Promise.all(
          ["channels where id", "channel_messages where channel_id", "message_mentions where channel_id", "channel_sidebar where channel_id"].map(
            async (from) => (await tx.query(`select 1 from public.${from} = $1`, [room])).rows.length > 0,
          ),
        ),
      );
    expect(await sees(DEV)).toEqual([true, true, true, true]);
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, DEV]);
    expect(await sees(DEV)).toEqual([false, false, false, false]);
  });
});

describe("writing", () => {
  it("message_post writes as the caller, records mentions from the body, and returns the same message for a repeated client_msg_id", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const key = nextId();
      const first = await post(tx, general, "Heads up @here and @Dev", ["here", DEV, OLU], key);
      const again = await post(tx, general, "Heads up @here and @Dev", ["here", DEV], key);
      expect(again.id).toBe(first.id);
      expect(first.author_id).toBe(PRIYA);
      const mentions = await tx.query<{ member_id: string | null; special: string | null }>(
        "select member_id, special from public.message_mentions where message_id = $1 order by special nulls first",
        [first.id],
      );
      // Olu isn't in the firm, so mentioning him records nothing.
      expect(mentions.rows).toEqual([
        { member_id: DEV, special: null },
        { member_id: null, special: "here" },
      ]);
      // The browser can't write rows itself.
      expect(
        await refused(tx, () =>
          tx.query("insert into public.channel_messages (workspace_id, channel_id, author_id, body_text) values ($1, $2, $3, 'sneaky')", [firm, general, RACHEL]),
        ),
      ).toBe("42501");
    });
  });

  it("message_post refuses another firm's channel, a private channel the caller isn't in, and text over 40,000 characters", async () => {
    const otherGeneral = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [other])).id;
    await asUser(db, RACHEL, async (tx) => {
      expect(await refused(tx, () => post(tx, otherGeneral, "Hi"))).toBe("42501");
      const long = "a".repeat(40_001);
      expect(await refused(tx, () => post(tx, general, long))).toBe("22001");
      expect(await refused(tx, () => post(tx, general, "   "))).toBe("22023");
      // A script tag is text like any other.
      const msg = await post(tx, general, "<script>alert(1)</script>");
      expect((await one<{ body_text: string }>("select body_text from public.channel_messages where id = $1", [msg.id], tx)).body_text).toBe(
        "<script>alert(1)</script>",
      );
    });
  });

  it("editing keeps every earlier version, which nobody can change or delete; only the author edits", async () => {
    const msg = await asUser(db, PRIYA, (tx) => post(tx, general, "Draft is in the folder."));
    await asUser(db, RACHEL, async (tx) => {
      expect(
        await refused(tx, () => tx.query("select public.message_edit($1, $2::jsonb, $3)", [msg.id, JSON.stringify(body("Changed")), "Changed"])),
      ).toBe("42501");
    });
    await asUser(db, PRIYA, async (tx) => {
      await tx.query("select public.message_edit($1, $2::jsonb, $3)", [msg.id, JSON.stringify(body("Draft v2 is in the folder.")), "Draft v2 is in the folder."]);
      await tx.query("select public.message_edit($1, $2::jsonb, $3)", [msg.id, JSON.stringify(body("Draft v3 is in the folder.")), "Draft v3 is in the folder."]);
      const now = await one<{ body_text: string; edited_at: string | null }>("select body_text, edited_at from public.channel_messages where id = $1", [msg.id], tx);
      expect(now.body_text).toBe("Draft v3 is in the folder.");
      expect(now.edited_at).not.toBeNull();
      const versions = await tx.query<{ body_text: string }>("select body_text from public.message_edits where message_id = $1 order by replaced_at", [msg.id]);
      expect(versions.rows.map((r) => r.body_text)).toEqual(["Draft is in the folder.", "Draft v2 is in the folder."]);
      expect(await refused(tx, () => tx.query("delete from public.message_edits where message_id = $1", [msg.id]))).toBe("42501");
    });
    // Not even the service role can rewrite history.
    expect(await db.transaction((tx) => refused(tx, () => tx.query("update public.message_edits set body_text = 'x' where message_id = $1", [msg.id])))).toBe("42501");
    expect(await db.transaction((tx) => refused(tx, () => tx.query("delete from public.message_edits where message_id = $1", [msg.id])))).toBe("42501");
    // Removing the message itself (as removing its firm, client or matter does) takes its earlier versions with it.
    await db.transaction((tx) => tx.query("delete from public.channel_messages where id = $1", [msg.id]));
    expect((await db.transaction((tx) => tx.query("select 1 from public.message_edits where message_id = $1", [msg.id]))).rows).toHaveLength(0);
  });

  it("deleting keeps the row with deleted_at and no visible text, and only the author, owners and admins may do it", async () => {
    const mine = await asUser(db, PRIYA, (tx) => post(tx, general, "Wrong thread, sorry."));
    const theirs = await asUser(db, DEV, (tx) => post(tx, general, "Lunch order?"));
    await asUser(db, DANIEL, async (tx) => {
      expect(await refused(tx, () => tx.query("select public.message_delete($1)", [mine.id]))).toBe("42501");
    });
    await asUser(db, PRIYA, (tx) => tx.query("select public.message_delete($1)", [mine.id]));
    await asUser(db, RACHEL, (tx) => tx.query("select public.message_delete($1)", [theirs.id]));
    await asUser(db, DANIEL, async (tx) => {
      const rows = await tx.query<{ body_text: string; deleted_at: string | null }>(
        "select body_text, deleted_at from public.channel_messages where id = any($1::uuid[])",
        [[mine.id, theirs.id]],
      );
      expect(rows.rows).toHaveLength(2);
      expect(rows.rows.every((r) => r.body_text === "" && r.deleted_at !== null)).toBe(true);
      // Daniel didn't write them and isn't an admin: their earlier text isn't his to read.
      expect((await tx.query("select 1 from public.message_edits where message_id = any($1::uuid[])", [[mine.id, theirs.id]])).rows).toHaveLength(0);
    });
    await asUser(db, RACHEL, async (tx) => {
      const kept = await tx.query<{ body_text: string }>("select body_text from public.message_edits where message_id = $1", [theirs.id]);
      expect(kept.rows.map((r) => r.body_text)).toEqual(["Lunch order?"]);
    });
  });
});

describe("unread", () => {
  it("channel_sidebar counts unread messages after the read marker, never the viewer's own, and mentions separately", async () => {
    const nda = await channelOf(db, "matter_id", vendorNda);
    // Priya posts, joining the channel. Rachel is its lead.
    await asUser(db, RACHEL, (tx) => post(tx, nda.id, "Northwind sent their markup."));
    await asUser(db, PRIYA, (tx) => post(tx, nda.id, "On it.", [RACHEL]));
    const gone = await asUser(db, PRIYA, (tx) => post(tx, nda.id, "Oops."));
    await asUser(db, PRIYA, (tx) => post(tx, nda.id, "Taking 5.1 now."));
    await asUser(db, PRIYA, (tx) => tx.query("select public.message_delete($1)", [gone.id]));
    await asUser(db, RACHEL, async (tx) => {
      const row = await one<{ unread_count: number; mention_count: number; name: string }>(
        "select unread_count, mention_count, name from public.channel_sidebar where channel_id = $1",
        [nda.id],
        tx,
      );
      expect(row).toMatchObject({ name: "vendor-nda", unread_count: 2, mention_count: 1 });
    });
    await asUser(db, PRIYA, async (tx) => {
      const row = await one<{ unread_count: number }>("select unread_count from public.channel_sidebar where channel_id = $1", [nda.id], tx);
      expect(row.unread_count).toBe(0);
    });
  });

  it("the read marker only moves forward", async () => {
    const nda = await channelOf(db, "matter_id", vendorNda);
    const msgs = (
      await db.query<{ id: string }>("select id from public.channel_messages where channel_id = $1 and kind = 'message' and deleted_at is null order by created_at, id", [
        nda.id,
      ])
    ).rows;
    const first = msgs[0]!.id;
    const last = msgs[msgs.length - 1]!.id;
    await asUser(db, RACHEL, async (tx) => {
      await tx.query("select public.channel_mark_read($1, $2)", [nda.id, last]);
      await tx.query("select public.channel_mark_read($1, $2)", [nda.id, first]);
      const row = await one<{ last_read_message_id: string; unread_count: number }>(
        "select last_read_message_id, unread_count from public.channel_sidebar where channel_id = $1",
        [nda.id],
        tx,
      );
      expect(row).toEqual({ last_read_message_id: last, unread_count: 0 });
    });
  });
});
