import "server-only";
import { excerpt, findsWords, matchRanges, named, parseSearch, searchesFor, searchQuery, searchTimes, type ChannelKind, type Excerpt, type MessageFile, type SearchKey, type SearchPart } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import { ROLE_LABELS, type FirmRole, type Viewer } from "@/server/viewer";
import { chipsIn, withNames, type Chips } from "./chips";
import { NAME, whereOf } from "./names";
import { databaseReady } from "./rows";

/*
 * Search, as the signed-in member. What's in the box is the whole search: the names in it are looked up among the
 * channels and people they can see, message_search finds ids in the conversations open to them, and every result is
 * read again as them before it's drawn.
 */

export const SEARCH_TABS = ["messages", "files", "channels", "people"] as const;
export type SearchTab = (typeof SEARCH_TABS)[number];
export type SearchSort = "relevant" | "newest";

export const SEARCH_PAGE = 20;
/** More than this many channels or people isn't a list to read through. */
const MOST = 50;
const LONGEST = 500;

export interface FoundMessage {
  id: string;
  channelId: string;
  /** "#vendor-nda", or a direct conversation's people. */
  where: string;
  authorId: string | null;
  author: string;
  at: string;
  /** The line of it that was found, with what to mark. */
  line: Excerpt;
  /** The names of the files sent with it. */
  files: string[];
  inThread: boolean;
  replies: number;
}

export interface FoundFile extends MessageFile {
  marks: [number, number][];
  messageId: string;
  channelId: string;
  where: string;
  by: string;
  at: string;
}

export interface FoundChannel {
  id: string;
  kind: ChannelKind;
  name: string;
  marks: [number, number][];
  topic: string | null;
  members: number;
  archived: boolean;
}

export interface FoundPerson {
  id: string;
  name: string;
  marks: [number, number][];
  email: string | null;
  role: string;
}

export interface Found {
  counts: Record<SearchTab, number>;
  /** The tab asked for has its results; the others have their count. */
  messages: FoundMessage[];
  files: FoundFile[];
  channels: FoundChannel[];
  people: FoundPerson[];
  /** Names in the search that nobody here has, and no channel. */
  unknown: { key: SearchKey; value: string }[];
}

/** What's found, or why nothing was looked for: there's nothing to look for yet, or the database isn't ready to. */
export type Search = { state: "found"; found: Found } | { state: "empty" };

/** Who and where a search names, as ids. Null when it doesn't say; empty when it says a name nobody has. */
interface Names {
  channels: string[] | null;
  notChannels: string[] | null;
  authors: string[] | null;
  notAuthors: string[] | null;
  addressed: string[] | null;
  unknown: Found["unknown"];
}

async function namesIn(q: Queryable, viewer: Viewer, parts: readonly SearchPart[]): Promise<Names> {
  const asks = (...keys: SearchKey[]) => parts.some((p) => p.key && keys.includes(p.key));
  const people = asks("from", "to")
    ? await rows<{ id: string; name: string }>(
        q,
        `select wm.user_id as id, ${NAME} as name from public.workspace_members wm left join public.profiles p on p.id = wm.user_id where wm.workspace_id = $1`,
        [viewer.firm.id],
      )
    : [];
  const isMe = (value: string) => /^@?(me|you)$/i.test(value);
  const inside = parts.filter((p) => p.key === "in").map((p) => p.value);
  const channel = (value: string) => value.replace(/^#/, "").toLowerCase();
  const placesOf = (which: string, ...more: unknown[]) =>
    rows<{ id: string; direct: boolean; title: string }>(
      q,
      `select c.id, c.dm_key is not null as direct, ltrim(${whereOf("$1")}, '#') as title from public.channels c where c.workspace_id = $2 and ${which}`,
      [viewer.id, viewer.firm.id, ...more],
    );
  // The direct ones, and the channels called just that. Only for part of a name does every channel have to be gone
  // through, and a large firm has thousands.
  let places = inside.length ? await placesOf("(c.dm_key is not null or c.name = any ($3::text[]))", inside.map(channel)) : [];
  if (inside.some((value) => !isMe(value) && !value.startsWith("@") && !places.some((p) => !p.direct && p.title === channel(value)))) places = await placesOf("true");
  const unknown: Names["unknown"] = [];
  const person = (value: string) => (isMe(value) ? [viewer.id] : named(value, people, (p) => p.name).map((p) => p.id));
  const place = (value: string) => {
    if (isMe(value)) return places.filter((p) => p.direct && p.title === "You").map((p) => p.id);
    const among = value.startsWith("#") ? places.filter((p) => !p.direct) : value.startsWith("@") ? places.filter((p) => p.direct) : places;
    return named(value, among, (p) => p.title).map((p) => p.id);
  };
  const ids = (key: SearchKey, not: boolean, find: (value: string) => string[]): string[] | null => {
    const asked = parts.filter((p) => p.key === key && p.not === not);
    if (!asked.length) return null;
    return [
      ...new Set(
        asked.flatMap(({ value }) => {
          const found = find(value);
          if (!found.length) unknown.push({ key, value: value.replace(/^[@#]/, "") });
          return found;
        }),
      ),
    ];
  };
  return {
    channels: ids("in", false, place),
    notChannels: ids("in", true, place),
    authors: ids("from", false, person),
    notAuthors: ids("from", true, person),
    addressed: ids("to", false, person),
    unknown,
  };
}

/** One found, and how many there are. */
interface Counted<T> {
  total: number;
  it: T;
}

/** SQL for one kind of search, and its fifteen parameters. */
const FIND = "public.message_search($1, $2, $3, $4::uuid[], $5::uuid[], $6::uuid[], $7::uuid[], $8::uuid[], $9::text[], $10::text[], $11::timestamptz, $12::timestamptz, $13, $14, $15) with ordinality s (message_id, file_id, total, n)";

/** What a search asks of message_search: its words, the names in it, and the fifteen parameters for a page of either kind. */
async function askedFor(q: Queryable, viewer: Viewer, parts: readonly SearchPart[], sort: SearchSort) {
  const words = searchQuery(parts);
  const names = await namesIn(q, viewer, parts);
  const { since, until } = searchTimes(parts, new Date(), viewer.firm.timezone);
  const said = (key: SearchKey) => {
    const values = parts.filter((p) => p.key === key).map((p) => p.value.toLowerCase());
    return values.length ? values : null;
  };
  const asks = (files: boolean, take: number, from: number) => [
    viewer.firm.id,
    files,
    words,
    names.channels,
    names.notChannels,
    names.authors,
    names.notAuthors,
    names.addressed,
    said("has"),
    said("is"),
    since,
    until,
    sort === "newest",
    take,
    from,
  ];
  return { words, names, asks };
}

/** The messages a search finds that match it best, closest first, and how many it finds. None when it has no words. */
export async function closestTo(q: Queryable, viewer: Viewer, text: string, take: number): Promise<{ ids: string[]; of: number }> {
  const parts = parseSearch(text.slice(0, LONGEST));
  if (!findsWords(parts)) return { ids: [], of: 0 };
  const { asks } = await askedFor(q, viewer, parts, "relevant");
  const found = await rows<{ id: string; of: number }>(q, `select s.message_id as id, s.total::int as of from ${FIND} order by s.n`, asks(false, take, 0));
  return { ids: found.map((m) => m.id), of: found[0]?.of ?? 0 };
}

/** `text` as it's typed in the box: what one tab finds, from `skip` on, and how much each of them does. */
export async function search(text: string, tab: SearchTab, sort: SearchSort, skip = 0): Promise<Search> {
  const parts = parseSearch(text.slice(0, LONGEST));
  if (!searchesFor(parts)) return { state: "empty" };
  return asViewer(async (q, viewer): Promise<Search> => {
    const { words, names, asks } = await askedFor(q, viewer, parts, sort);
    const count = async (files: boolean) => (await rows<{ total: number }>(q, `select s.total::int as total from ${FIND}`, asks(files, 1, 0)))[0]?.total ?? 0;

    const messages =
      tab === "messages"
        ? await rows<Counted<Omit<FoundMessage, "line">> & { text: string; chips: Chips }>(
            q,
            `select s.total::int as total, m.body_text as text, ${chipsIn("m.body")} as chips, json_build_object('id', m.id, 'channelId', m.channel_id, 'where', ${whereOf("$16")},
                    'authorId', m.author_id, 'author', case when m.author_id is null then 'Spector' else ${NAME} end, 'at', m.created_at,
                    'files', coalesce((select json_agg(f.name order by f.created_at, f.id) from public.message_files f where f.message_id = m.id), '[]'::json),
                    'inThread', m.thread_parent_id is not null, 'replies', m.reply_count) as it
             from ${FIND}
             join public.channel_messages m on m.id = s.message_id
             join public.channels c on c.id = m.channel_id
             left join public.profiles p on p.id = m.author_id
             order by s.n`,
            [...asks(false, SEARCH_PAGE, skip), viewer.id],
          )
        : [];
    const files =
      tab === "files"
        ? await rows<Counted<Omit<FoundFile, "marks">>>(
            q,
            `select s.total::int as total, json_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size, 'width', f.width, 'height', f.height,
                    'messageId', m.id, 'channelId', m.channel_id, 'where', ${whereOf("$16")}, 'by', ${NAME}, 'at', m.created_at) as it
             from ${FIND}
             join public.message_files f on f.id = s.file_id
             join public.channel_messages m on m.id = s.message_id
             join public.channels c on c.id = m.channel_id
             left join public.profiles p on p.id = f.uploaded_by
             order by s.n`,
            [...asks(true, SEARCH_PAGE, skip), viewer.id],
          )
        : [];
    // By their names, or their client's or matter's: what else the search asks is about messages.
    const channels =
      words && (await databaseReady(q))
        ? await rows<Counted<Omit<FoundChannel, "marks">>>(
            q,
            `select count(*) over ()::int as total, json_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'topic', c.topic, 'archived', c.archived_at is not null,
                    'members', (select count(*)::int from public.channel_members cm where cm.channel_id = c.id)) as it
             from private.channels_called($1, $2) s (id) join public.channels c on c.id = s.id
             order by c.archived_at is not null, c.name limit ${MOST}`,
            [viewer.firm.id, words],
          )
        : [];
    const people = words
      ? await rows<Counted<Omit<FoundPerson, "marks">>>(
          q,
          `select count(*) over ()::int as total, json_build_object('id', wm.user_id, 'name', ${NAME}, 'email', p.email, 'role', wm.role) as it
           from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
           where wm.workspace_id = $1
             and to_tsvector('simple', private.search_words(concat_ws(' ', ${NAME}, split_part(p.email, '@', 1)))) @@ to_tsquery('simple', $2)
           order by ${NAME}, wm.user_id limit ${MOST}`,
          [viewer.firm.id, words],
        )
      : [];
    const marks = (name: string) => matchRanges(name, parts);
    return {
      state: "found",
      found: {
        counts: {
          // A page past the end has nothing to say how many there are.
          messages: messages[0]?.total ?? (tab === "messages" && skip === 0 ? 0 : await count(false)),
          files: files[0]?.total ?? (tab === "files" && skip === 0 ? 0 : await count(true)),
          channels: channels[0]?.total ?? 0,
          people: people[0]?.total ?? 0,
        },
        messages: messages.map((m) => ({ ...m.it, line: excerpt(withNames(m).text, parts) })),
        files: files.map(({ it }) => ({ ...it, marks: marks(it.name) })),
        channels: tab === "channels" ? channels.map(({ it }) => ({ ...it, marks: marks(it.name) })) : [],
        people: tab === "people" ? people.map(({ it }) => ({ ...it, marks: marks(it.name), role: ROLE_LABELS[it.role as FirmRole] ?? it.role })) : [],
        unknown: names.unknown,
      },
    };
  });
}

export interface SearchNames {
  /** Every channel the viewer may open, those that are archived last. */
  channels: { id: string; name: string; archived: boolean }[];
  /** Everyone at the firm, the viewer too. */
  people: { id: string; name: string }[];
}

/** The names the box offers after in:, from: and to:, and opens; and what a #name in a message can be. */
export async function searchNames(): Promise<SearchNames> {
  return asViewer(async (q, viewer) => ({
    channels: await rows(q, "select c.id, c.name, c.archived_at is not null as archived from public.channels c where c.workspace_id = $1 and c.name is not null order by 3, 2", [viewer.firm.id]),
    people: await rows(q, `select wm.user_id as id, ${NAME} as name from public.workspace_members wm left join public.profiles p on p.id = wm.user_id where wm.workspace_id = $1 order by 2`, [viewer.firm.id]),
  }));
}
