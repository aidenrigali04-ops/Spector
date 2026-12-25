import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { localConversations, seedBody, seedLocalMessages, SEED_CHANNELS } from "../src/seed-messages";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * The local firm's conversations (seed-messages.ts). Dana ends with two unread messages in the contract dispute's
 * channel and an unread mention from Priya; Priya is off the Ridgeway wall, so she never sees its channel.
 */
const { dana, sam, priya } = SEED.people;
const NOW = new Date("2026-12-20T17:00:00Z");

describe("localConversations", () => {
  it("is the same for the same time, and moves with it", () => {
    const a = localConversations(NOW);
    expect(localConversations(NOW)).toEqual(a);
    const later = localConversations(new Date(NOW.getTime() + 86_400_000));
    expect(later.messages.map((m) => m.id)).toEqual(a.messages.map((m) => m.id));
    expect(later.messages.map((m) => Date.parse(m.at) - Date.parse(a.messages.find((x) => x.id === m.id)!.at))).toEqual(
      a.messages.map(() => 86_400_000),
    );
  });

  it("is oldest first, two weeks of #firm-general, with the edge cases the list must draw", () => {
    const { messages } = localConversations(NOW);
    const times = messages.map((m) => m.at);
    expect([...times].sort()).toEqual(times);
    const general = messages.filter((m) => m.channel === "general");
    expect((NOW.getTime() - Date.parse(general[0]!.at)) / 86_400_000).toBeGreaterThan(13);
    expect(messages.some((m) => m.edited)).toBe(true);
    expect(messages.some((m) => m.deleted)).toBe(true);
    expect(messages.some((m) => m.bodyText.includes("José Álvarez"))).toBe(true);
    expect(messages.some((m) => /^\p{Extended_Pictographic}+$/u.test(m.bodyText))).toBe(true);
    expect(messages.some((m) => m.bodyText.length === 2000)).toBe(true);
    expect(messages.some((m) => m.bodyText.includes("https://example.com/cle/courses_(ny-nj)"))).toBe(true);
  });

  it("links only to example.com", () => {
    const urls = localConversations(NOW).messages.flatMap((m) => m.bodyText.match(/https?:\/\/[^\s)]+/g) ?? []);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(new URL(u).hostname).toBe("example.com");
  });

  it("writes mentions as mention nodes, with the name in the plain text", () => {
    expect(seedBody("Ask {@sam}.\nThanks")).toEqual({
      body: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Ask " },
              { type: "mention", attrs: { id: sam, label: "Sam Reyes" } },
              { type: "text", text: "." },
              { type: "hardBreak" },
              { type: "text", text: "Thanks" },
            ],
          },
        ],
      },
      bodyText: "Ask @Sam Reyes.\nThanks",
    });
  });
});

describe("seedLocalMessages", () => {
  let db: TestPg;
  beforeAll(async () => {
    db = await createTestDb();
    await seedTestFirm(db);
  }, 60_000);

  const sidebar = (user: string) =>
    asUser(db, user, async (tx) => {
      const { rows } = await tx.query<{ channel_id: string; kind: string; name: string | null; unread_count: number; mention_count: number }>(
        "select channel_id, kind, name, unread_count, mention_count from public.channel_sidebar order by kind, name",
      );
      return rows;
    });

  it("leaves Dana two unread messages in the contract dispute and one unread mention from Priya", async () => {
    const rows = await sidebar(dana);
    const dispute = rows.find((r) => r.name === "bellhaven-contract-dispute");
    expect(dispute).toMatchObject({ unread_count: 2, mention_count: 0 });
    expect(rows.find((r) => r.channel_id === SEED_CHANNELS.danaPriya)).toMatchObject({ unread_count: 1, mention_count: 1 });
    const others = rows.filter((r) => r.channel_id !== dispute!.channel_id && r.channel_id !== SEED_CHANNELS.danaPriya);
    expect(others.every((r) => r.unread_count === 0)).toBe(true);
  });

  it("leaves Dana one unread reply, from Priya, in the thread about the markup, and everyone else up to date", async () => {
    await asUser(db, dana, async (tx) => {
      const threads = await tx.query<{ body_text: string; reply_count: number; unread: string[] }>(
        `select p.body_text, p.reply_count, array(select m.body_text from public.channel_messages m
           where m.thread_parent_id = p.id and m.created_at > f.last_read_at) as unread
         from public.thread_follows f join public.channel_messages p on p.id = f.parent_id where f.user_id = $1 order by p.created_at`,
        [dana],
      );
      expect(threads.rows).toEqual([
        { body_text: expect.stringContaining("annual review"), reply_count: 2, unread: [] },
        { body_text: expect.stringContaining("their markup"), reply_count: 3, unread: ["That's narrower than our last draft. I'll compare the two."] },
      ]);
    });
    const behind = await db.query(
      `select 1 from public.thread_follows f join public.channel_messages p on p.id = f.parent_id where f.user_id <> $1 and f.last_read_at < p.last_reply_at`,
      [dana],
    );
    expect(behind.rows).toHaveLength(0);
  });

  it("keeps three messages for Dana, one with a reminder to come, and only she sees them", async () => {
    const saved = (user: string) => asUser(db, user, async (tx) => (await tx.query<{ state: string; soon: boolean | null }>("select state, remind_at > now() as soon from public.saved_messages order by state, remind_at nulls last")).rows);
    expect(await saved(dana)).toEqual([{ state: "completed", soon: null }, { state: "in_progress", soon: true }, { state: "in_progress", soon: null }]);
    expect(await saved(priya)).toEqual([]);
  });

  it("opens the record channels, the direct messages and the group, and leaves the archived channel out of the sidebar", async () => {
    const names = (await sidebar(dana)).map((r) => r.name ?? r.kind);
    expect(names).toEqual(
      expect.arrayContaining(["firm-general", "bellhaven-marine-supply-inc", "bellhaven-contract-dispute", "ridgeway-acquisition-review", "dm", "group_dm"]),
    );
    expect(names).not.toContain(expect.stringMatching(/^holiday-party/));
    const archived = await asUser(db, dana, (tx) => tx.query<{ archived_at: string | null }>("select archived_at from public.channels where id = $1", [SEED_CHANNELS.holidayParty]));
    expect(archived.rows[0]!.archived_at).not.toBeNull();
  });

  it("keeps the walled Ridgeway channel and Dana's direct message with Sam from Priya", async () => {
    const rows = await sidebar(priya);
    expect(rows.map((r) => r.name)).not.toContain("ridgeway-acquisition-review");
    expect(rows.map((r) => r.channel_id)).not.toContain(SEED_CHANNELS.danaSam);
    await asUser(db, priya, async (tx) => {
      const leaked = await tx.query("select 1 from public.channel_messages where body_text ilike '%ridgeway%' or channel_id = $1", [SEED_CHANNELS.danaSam]);
      expect(leaked.rows).toHaveLength(0);
    });
  });

  it("keeps the edited message's earlier text and the deleted one's line", async () => {
    await asUser(db, dana, async (tx) => {
      const edited = await tx.query<{ body_text: string; edited_at: string | null; before: string }>(
        `select m.body_text, m.edited_at, e.body_text as before from public.channel_messages m join public.message_edits e on e.message_id = m.id
         where e.reason = 'edited'`,
      );
      expect(edited.rows).toEqual([
        expect.objectContaining({ body_text: expect.stringContaining("subject lines"), before: "Please keep client names out of calendar invites." }),
      ]);
      const deleted = await tx.query<{ body_text: string; deleted_at: string | null }>(
        "select body_text, deleted_at from public.channel_messages where deleted_at is not null",
      );
      expect(deleted.rows).toEqual([expect.objectContaining({ body_text: "" })]);
    });
  });

  it("uses only example.com addresses for its people", async () => {
    const { rows } = await db.query<{ email: string }>(
      "select u.email from auth.users u join public.workspace_members m on m.user_id = u.id where m.workspace_id = $1",
      [SEED.firmId],
    );
    expect(rows.every((r) => r.email.endsWith("@example.com"))).toBe(true);
  });

  it("adds nothing on a second run", async () => {
    const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from public.channel_messages")).rows[0]!.n;
    const before = await count();
    await seedLocalMessages(testSpectorDb(db));
    expect(await count()).toBe(before);
  });
});
