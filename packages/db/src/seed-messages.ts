import type { Queryable, SpectorDb } from "./types";

/*
 * Messages for the local firm (Marrow & Lisle): two weeks of #firm-general, the Bellhaven client channel, the
 * contract dispute's channel with the story from the blueprint's wireframe, the walled Ridgeway acquisition's
 * channel (Priya is off the wall), Dana's direct messages with Sam and with Priya, a group message of all three,
 * and an archived channel. Invented names; every link on example.com. Every time is relative to `now`.
 *
 * Dana ends with two unread messages in #bellhaven-contract-dispute (Sam asks @Priya to take 5.1; Priya is on it)
 * and an unread mention from Priya in their direct message. The history carries the edge cases the message list
 * must draw: an edited message, a deleted one, accents, a message of only emoji, a 2,000-character message and a
 * link with parentheses.
 *
 * The 10,000-message channel for the speed test is not seeded here: every test that opens a local database runs
 * this seed, so the speed test seeds its own (Task 5).
 */

const FIRM = "5eed0000-0000-4000-8000-00000000f177";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
const BELLHAVEN = "5eed0000-0000-4000-8000-0000000c11e1";
const CONTRACT_DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const RIDGEWAY_ACQUISITION = "5eed0000-0000-4000-8000-00000000a773";

const NAMES: Record<string, string> = { [DANA]: "Dana Okafor", [SAM]: "Sam Reyes", [PRIYA]: "Priya Natarajan" };
const WHO = { dana: DANA, sam: SAM, priya: PRIYA } as const;

/** The conversations the seed opens itself; record channels and #firm-general come from the database's triggers. */
export const SEED_CHANNELS = {
  danaSam: "5eed3000-0000-4000-8000-00000000c001",
  danaPriya: "5eed3000-0000-4000-8000-00000000c002",
  group: "5eed3000-0000-4000-8000-00000000c003",
  holidayParty: "5eed3000-0000-4000-8000-00000000c004",
} as const;

export type SeedChannelKey = "general" | "bellhaven" | "contractDispute" | "ridgeway" | keyof typeof SEED_CHANNELS;

export interface SeedMessage {
  id: string;
  channel: SeedChannelKey;
  author: string;
  at: string;
  body: { type: "doc"; content: unknown[] };
  bodyText: string;
  /** What it said before an edit, with the edit's time. */
  edited?: { bodyText: string; at: string };
  deleted?: { at: string };
}

/** Where each person's read marker sits, when it isn't at the channel's newest message: the message before. */
export interface SeedReadMarker {
  channel: SeedChannelKey;
  user: string;
  /** The last message read; the ones after it are unread. */
  messageId: string;
}

const LONG_NOTE =
  "Notes from the supply agreement review, for anyone picking this up. " +
  "Section 2 covers delivery windows; Bellhaven wants thirty days, the vendor offered forty-five, and we think thirty-five is where it lands. ".repeat(14);

interface Line {
  channel: SeedChannelKey;
  who: keyof typeof WHO;
  /** Minutes before now. */
  ago: number;
  /** Text; `{@sam}` is a mention and `\n` a line break. */
  text: string;
  editedFrom?: string;
  deleted?: true;
}

const DAY = 24 * 60;

const LINES: Line[] = [
  // #firm-general, two weeks.
  { channel: "general", who: "dana", ago: 14 * DAY + 30, text: "Good morning, everyone. The office is closed on the 24th and 25th; the phones go to the answering service." },
  { channel: "general", who: "sam", ago: 13 * DAY + 200, text: "Thanks, Dana. I'll be in on the 26th for the Bellhaven filing." },
  { channel: "general", who: "priya", ago: 12 * DAY + 90, text: "The new scanner on the second floor is set up. It sends to your inbox by default." },
  { channel: "general", who: "dana", ago: 10 * DAY + 45, text: "Lunch is on the firm Friday. José Álvarez from Bellhaven is joining us for the first half hour." },
  { channel: "general", who: "priya", ago: 10 * DAY + 40, text: "🎉🎉🎉" },
  { channel: "general", who: "sam", ago: 9 * DAY + 300, text: "CLE reminder: the ethics credit is due by the 31st. The course list is at https://example.com/cle/courses_(ny-nj)." },
  { channel: "general", who: "dana", ago: 7 * DAY + 60, text: "Please keep client names out of the subject lines of calendar invites.", editedFrom: "Please keep client names out of calendar invites." },
  { channel: "general", who: "priya", ago: 6 * DAY + 20, text: "Wrong channel, sorry.", deleted: true },
  { channel: "general", who: "sam", ago: 5 * DAY + 400, text: "Has anyone used the new docket alerts? They caught a hearing date change for me this morning." },
  { channel: "general", who: "priya", ago: 5 * DAY + 380, text: "Yes, they're good. I set them up for every open litigation matter." },
  { channel: "general", who: "dana", ago: 2 * DAY + 100, text: "Holiday cards go out Monday. If you'd like a client added, tell {@priya} by Friday." },
  { channel: "general", who: "priya", ago: 1 * DAY + 50, text: "Card list is closed. Thanks, all." },

  // The Bellhaven client channel.
  { channel: "bellhaven", who: "dana", ago: 8 * DAY + 120, text: "Bellhaven's annual review is booked for January. {@sam}, can you pull the open matters list?" },
  { channel: "bellhaven", who: "sam", ago: 8 * DAY + 60, text: "Will do. Two open matters and the lease renewal in progress." },
  { channel: "bellhaven", who: "sam", ago: 3 * DAY + 30, text: LONG_NOTE.slice(0, 2000) },

  // The contract dispute: the wireframe's story.
  { channel: "contractDispute", who: "sam", ago: 2 * DAY + 200, text: "Opened this channel's history with the complaint and the answer. Both are in the matter's documents." },
  { channel: "contractDispute", who: "sam", ago: 95, text: "Bellhaven's counsel sent their markup on the settlement terms." },
  { channel: "contractDispute", who: "dana", ago: 80, text: "Thanks. I'll read it tonight." },
  { channel: "contractDispute", who: "sam", ago: 42, text: "I'm fine on 2.3. {@priya}, can you take 5.1?" },
  { channel: "contractDispute", who: "priya", ago: 38, text: "On it. Redlines by Thursday." },

  // The walled Ridgeway acquisition: Dana and Sam only.
  { channel: "ridgeway", who: "dana", ago: 4 * DAY + 100, text: "Diligence room opens Monday. Keep everything about Ridgeway in this channel." },
  { channel: "ridgeway", who: "sam", ago: 4 * DAY + 60, text: "Understood. I'll start with the material contracts." },

  // Direct messages.
  { channel: "danaSam", who: "sam", ago: 3 * DAY + 10, text: "Do you have ten minutes before the Bellhaven call?" },
  { channel: "danaSam", who: "dana", ago: 3 * DAY + 5, text: "Yes, come by." },
  { channel: "danaSam", who: "sam", ago: 300, text: "The court moved the status conference to 2:30.\nI updated the calendar." },
  { channel: "danaPriya", who: "dana", ago: 2 * DAY + 30, text: "Could you check the lease renewal's notice dates?" },
  { channel: "danaPriya", who: "priya", ago: 2 * DAY + 10, text: "Done. Notice is due February 1." },
  { channel: "danaPriya", who: "priya", ago: 25, text: "{@dana} the Bellhaven engagement letter is back, signed. It's filed on the client." },
  { channel: "group", who: "dana", ago: 6 * DAY + 15, text: "Team lunch Thursday? I'll book somewhere near the courthouse." },
  { channel: "group", who: "sam", ago: 6 * DAY + 10, text: "Works for me." },
  { channel: "group", who: "priya", ago: 6 * DAY + 5, text: "Me too 👍" },

  // An archived channel.
  { channel: "holidayParty", who: "priya", ago: 360 * DAY, text: "The party is at 6 on the 18th. RSVP by the 10th." },
  { channel: "holidayParty", who: "dana", ago: 358 * DAY, text: "Thanks for organizing, Priya." },
];

const messageId = (n: number) => `5eed3000-0000-4000-8000-${(0x10000 + n).toString(16).padStart(12, "0")}`;

/** A Slice 1 body from text: paragraphs from blank-free lines, hard breaks inside, and `{@who}` mentions. */
export function seedBody(text: string): { body: SeedMessage["body"]; bodyText: string } {
  const content: unknown[] = [];
  let plain = "";
  text.split("\n").forEach((line, i) => {
    if (i > 0) {
      content.push({ type: "hardBreak" });
      plain += "\n";
    }
    for (const part of line.split(/(\{@\w+\})/)) {
      const m = /^\{@(\w+)\}$/.exec(part);
      if (m) {
        const id = WHO[m[1] as keyof typeof WHO];
        content.push({ type: "mention", attrs: { id, label: NAMES[id] } });
        plain += `@${NAMES[id]}`;
      } else if (part) {
        content.push({ type: "text", text: part });
        plain += part;
      }
    }
  });
  return { body: { type: "doc", content: [{ type: "paragraph", content }] }, bodyText: plain };
}

/** The local firm's conversations, oldest first, with every time relative to `now`. */
export function localConversations(now: Date): { messages: SeedMessage[]; unread: SeedReadMarker[] } {
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const lines = [...LINES].sort((a, b) => b.ago - a.ago);
  const messages = lines.map((l, i): SeedMessage => {
    const { body, bodyText } = seedBody(l.text);
    return {
      id: messageId(i + 1),
      channel: l.channel,
      author: WHO[l.who],
      at: at(l.ago),
      body,
      bodyText,
      ...(l.editedFrom ? { edited: { bodyText: l.editedFrom, at: at(l.ago - 3) } } : {}),
      ...(l.deleted ? { deleted: { at: at(l.ago - 1) } } : {}),
    };
  });
  const before = (channel: SeedChannelKey, text: string) => {
    const inChannel = messages.filter((m) => m.channel === channel);
    const i = inChannel.findIndex((m) => m.bodyText.startsWith(text));
    return inChannel[i - 1]!.id;
  };
  return {
    messages,
    unread: [
      { channel: "contractDispute", user: DANA, messageId: before("contractDispute", "I'm fine on 2.3") },
      { channel: "danaPriya", user: DANA, messageId: before("danaPriya", "@Dana Okafor the Bellhaven") },
    ],
  };
}

const MEMBERS: Partial<Record<SeedChannelKey, string[]>> = {
  bellhaven: [DANA, SAM],
  contractDispute: [DANA, SAM, PRIYA],
  ridgeway: [DANA, SAM],
  danaSam: [DANA, SAM],
  danaPriya: [DANA, PRIYA],
  group: [DANA, SAM, PRIYA],
  holidayParty: [DANA, SAM, PRIYA],
};

/**
 * Seeds the conversations, once: skipped when the first seeded message exists, or when the firm, its people or the
 * record channels are gone. Runs as the server, writing what message_post, message_edit and message_delete would.
 */
export async function seedLocalMessages(db: SpectorDb, now: Date = new Date()): Promise<void> {
  const { messages, unread } = localConversations(now);
  await db.asServer(async (q) => {
    const first = await q.query("select 1 from public.channel_messages where id = $1", [messages[0]!.id]);
    if (first.rows.length > 0) return;
    const people = await q.query<{ user_id: string }>("select user_id from public.workspace_members where workspace_id = $1 and user_id = any($2)", [
      FIRM,
      [DANA, SAM, PRIYA],
    ]);
    if (people.rows.length < 3) return;

    const channels = await openChannels(q, now);
    if (!channels) return;

    for (const [key, members] of Object.entries(MEMBERS)) {
      await q.query("select private.channel_add_members($1, $2)", [channels[key as SeedChannelKey], members]);
    }

    for (const m of messages) {
      const channel = channels[m.channel];
      const firstBody = m.edited ? seedBody(m.edited.bodyText) : { body: m.body, bodyText: m.bodyText };
      await q.query(
        `insert into public.channel_messages (id, workspace_id, channel_id, author_id, author_kind, kind, body, body_text, client_msg_id, created_at)
         values ($1, $2, $3, $4, 'member', 'message', $5::jsonb, $6, $1, $7)`,
        [m.id, FIRM, channel, m.author, JSON.stringify(firstBody.body), firstBody.bodyText, m.at],
      );
      if (m.edited) {
        await q.query(
          `insert into public.message_edits (workspace_id, message_id, body, body_text, replaced_at, replaced_by, reason)
           select workspace_id, id, body, body_text, $2, author_id, 'edited' from public.channel_messages where id = $1`,
          [m.id, m.edited.at],
        );
        await q.query("update public.channel_messages set body = $2::jsonb, body_text = $3, edited_at = $4 where id = $1", [
          m.id,
          JSON.stringify(m.body),
          m.bodyText,
          m.edited.at,
        ]);
      }
      if (m.deleted) {
        await q.query(
          `insert into public.message_edits (workspace_id, message_id, body, body_text, replaced_at, replaced_by, reason)
           select workspace_id, id, body, body_text, $2, author_id, 'deleted' from public.channel_messages where id = $1`,
          [m.id, m.deleted.at],
        );
        await q.query(
          `update public.channel_messages set body = '{"type":"doc","content":[]}'::jsonb, body_text = '', deleted_at = $2, deleted_by = author_id
           where id = $1`,
          [m.id, m.deleted.at],
        );
      } else {
        await q.query("select private.record_mentions(m) from public.channel_messages m where m.id = $1", [m.id]);
      }
    }

    // Everyone has read everything, but for Dana's unread messages.
    await q.query(
      `update public.channel_members cm
       set last_read_message_id = n.id, last_read_at = n.created_at
       from (
         select distinct on (channel_id) channel_id, id, created_at from public.channel_messages
         where channel_id = any($1) order by channel_id, created_at desc, id desc
       ) n
       where cm.channel_id = n.channel_id`,
      [Object.values(channels)],
    );
    for (const u of unread) {
      await q.query(
        `update public.channel_members cm set last_read_message_id = m.id, last_read_at = m.created_at
         from public.channel_messages m where m.id = $3 and cm.channel_id = $1 and cm.user_id = $2`,
        [channels[u.channel], u.user, u.messageId],
      );
    }
  });
}

/** Finds the channels the triggers opened and opens the rest. Null when a record channel is gone. */
async function openChannels(q: Queryable, now: Date): Promise<Record<SeedChannelKey, string> | null> {
  const found = await q.query<{ id: string; kind: string; client_id: string | null; matter_id: string | null }>(
    `select id, kind, client_id, matter_id from public.channels
     where workspace_id = $1 and (kind = 'general' or client_id = $2 or matter_id = any($3))`,
    [FIRM, BELLHAVEN, [CONTRACT_DISPUTE, RIDGEWAY_ACQUISITION]],
  );
  const by = (f: (r: (typeof found.rows)[number]) => boolean) => found.rows.find(f)?.id;
  const general = by((r) => r.kind === "general");
  const bellhaven = by((r) => r.client_id === BELLHAVEN);
  const contractDispute = by((r) => r.matter_id === CONTRACT_DISPUTE);
  const ridgeway = by((r) => r.matter_id === RIDGEWAY_ACQUISITION);
  if (!general || !bellhaven || !contractDispute || !ridgeway) return null;

  const dmKey = (...ids: string[]) => [...ids].sort().join(":");
  const year = new Date(now.getTime() - 360 * DAY * 60_000).getUTCFullYear();
  await q.query(
    `insert into public.channels (id, workspace_id, kind, name, dm_key, description, created_by, created_at, archived_at)
     values ($1, $5, 'dm', null, $6, null, $9, $10, null),
            ($2, $5, 'dm', null, $7, null, $9, $10, null),
            ($3, $5, 'group_dm', null, $8, null, $9, $10, null),
            ($4, $5, 'open', $11, null, 'Plans for the firm''s holiday party.', $12, $13, $14)
     on conflict (id) do nothing`,
    [
      SEED_CHANNELS.danaSam,
      SEED_CHANNELS.danaPriya,
      SEED_CHANNELS.group,
      SEED_CHANNELS.holidayParty,
      FIRM,
      dmKey(DANA, SAM),
      dmKey(DANA, PRIYA),
      dmKey(DANA, SAM, PRIYA),
      DANA,
      new Date(now.getTime() - 30 * DAY * 60_000).toISOString(),
      `holiday-party-${year}`,
      PRIYA,
      new Date(now.getTime() - 365 * DAY * 60_000).toISOString(),
      new Date(now.getTime() - 340 * DAY * 60_000).toISOString(),
    ],
  );
  return { general, bellhaven, contractDispute, ridgeway, ...SEED_CHANNELS };
}
