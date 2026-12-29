import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fold, matterWords, nearestMatters } from "@spector/core";
import { TAKEN_OUT, type SpectorDb } from "@spector/db";
import { aiFeatureOn } from "@/lib/ai-features";
import type { Member } from "@/lib/member";
import { rows } from "../sql";

export const AI_DECLINED_COPY = "This client declined AI use, so Spector doesn't read their records. It's under AI use on the client's page.";
export const TAKE_OUT = "Take it out, then ask again.";
/** Of what somebody typed or sent. */
export const namesDeclinedCopy = (client: string) => `This names ${client}, a client who declined AI use, so Spector didn't read it. ${TAKE_OUT}`;
/** Of what they asked before, which they can't take out: one sentence of an answer's `notRead`. */
export const EARLIER_LEFT_OUT = "An earlier question here names a client who declined AI use, so Spector left it out.";

/**
 * Which of these clients said no to AI use (`clients.ai_consent`, "AI use" on the client's page). Their records are
 * never given to a model. No answer on file isn't a no. Read with the server's own rights, so a no counts even when
 * the person asking can't open the client; nothing of the client is said back.
 */
export async function clientsWhoDeclinedAi(db: SpectorDb, firmId: string, clientIds: readonly string[]): Promise<Set<string>> {
  if (!clientIds.length) return new Set();
  const { rows } = await db.asServer((q) =>
    q.query<{ id: string }>("select id from public.clients where workspace_id = $1 and id = any($2::uuid[]) and ai_consent is false", [firmId, [...new Set(clientIds)]]),
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * Which of these people belong with a client who said no to AI use: they're at that client, or a party on a matter of
 * theirs. For a feature that reads people across the firm. Read with the server's own rights, as above.
 */
export async function peopleOfClientsWhoDeclinedAi(db: SpectorDb, firmId: string, personIds: readonly string[]): Promise<Set<string>> {
  if (!personIds.length) return new Set();
  const { rows } = await db.asServer((q) =>
    q.query<{ id: string }>(
      `select p.id from public.people p
       where p.workspace_id = $1 and p.id = any($2::uuid[]) and exists (
         select 1 from public.clients c where c.workspace_id = $1 and c.ai_consent is false
           and (c.id = p.client_id or exists (select 1 from public.matters m join public.matter_parties mp on mp.matter_id = m.id where m.client_id = c.id and mp.person_id = p.id)))`,
      [firmId, [...new Set(personIds)]],
    ),
  );
  return new Set(rows.map((r) => r.id));
}

/** Which of these matters are for a client who said no to AI use. Read with the server's own rights, as above. */
export async function mattersWhoseClientDeclinedAi(db: SpectorDb, firmId: string, matterIds: readonly string[]): Promise<Set<string>> {
  if (!matterIds.length) return new Set();
  const { rows } = await db.asServer((q) =>
    q.query<{ id: string }>("select m.id from public.matters m join public.clients c on c.id = m.client_id where m.workspace_id = $1 and m.id = any($2::uuid[]) and c.ai_consent is false", [firmId, [...new Set(matterIds)]]),
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * Whether the client this matter is for said no to AI use. For what's read or run on one matter: a page of its records,
 * a chat about it, a draft from it. Read with the server's own rights, as above, so nobody has to be signed in and no
 * wall can hide a no. A matter that isn't there throws, as a failed look does: neither passes for "didn't decline".
 */
export async function matterClientDeclinedAi(db: SpectorDb, firmId: string, matterId: string): Promise<boolean> {
  const { rows } = await db.asServer((q) =>
    q.query<{ declined: boolean }>("select c.ai_consent is false as declined from public.matters m join public.clients c on c.id = m.client_id where m.workspace_id = $1 and m.id = $2", [firmId, matterId]),
  );
  if (!rows[0]) throw new Error("Whether this matter's client declined AI use couldn't be looked up");
  return rows[0].declined;
}

const plain = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** A name without the ending a letterhead may leave out ("LLC"). */
const ENDINGS = "llc|l l c|inc|incorporated|co|corp|corporation|company|ltd|limited|llp|lp|pllc|pc|plc";
const short = (name: string) => plain(name).replace(new RegExp(`( (?:${ENDINGS}))+$`), "");
const ENDS = new RegExp(`^(?:${ENDINGS}) `);

/** Whether a text says a name. One word without its ending could be any word, so it has to be a line of its own. */
const says = (text: string) => {
  const said = ` ${plain(text)} `;
  const lines = new Set(text.split(/[\n\r\t|•·]+/).map(plain));
  return {
    whole: ({ whole }: Name): boolean => whole !== "" && said.includes(` ${whole} `),
    less: ({ less }: Name): boolean => less.includes(" ") && said.includes(` ${less} `),
    line: ({ less }: Name): boolean => less !== "" && lines.has(less),
    ending: ({ whole }: Name): boolean => said.split(` ${whole} `).slice(1).some((after) => ENDS.test(after)),
  };
};
interface Name {
  whole: string;
  less: string;
}

interface Declined {
  name: string;
  domain: string | null;
  names: string[] | null;
  emails: string[] | null;
}
/** The firm's clients who said no, with what a text can name them by. */
const DECLINED = `select c.name, c.domain,
    (select array_agg(a.alias) from public.name_aliases a where a.client_id = c.id) as names,
    array_remove((select array_agg(p.email) from public.people p where p.client_id = c.id and p.deleted_at is null) || c.email, null) as emails
  from public.clients c
  where c.workspace_id = $1 and c.deleted_at is null and c.ai_consent is false
  order by c.name`;

/** How a text is read for names: in any words, or `asClient`, where a case it cites names nobody and an everyday word is no name. */
type How = "anyWords" | "asClient";

/** The first of these clients a text names: by any name they go by, their website, or an email of theirs or of someone at theirs. */
async function namedIn(declined: readonly Declined[], how: How = "anyWords"): Promise<(text: string) => string | null> {
  const known = declined.map((c) => ({ ...c, names: [c.name, ...(c.names ?? [])].map((n): Name => ({ whole: plain(n), less: short(n) })), emails: new Set((c.emails ?? []).map((e) => e.toLowerCase())) }));
  const everyday = how === "asClient" ? await everydayWords(known.flatMap((c) => c.names.map((n) => n.whole)).filter((n) => n && !n.includes(" "))) : new Set<string>();
  return (text) => {
    const said = says(text);
    const names = (n: Name): boolean => {
      if (how === "anyWords") return said.whole(n) || said.less(n) || said.line(n);
      if (said.line(n)) return true;
      return (everyday.has(n.whole) ? said.ending(n) : said.whole(n) || said.less(n)) && !onlyCited(text, n);
    };
    const addresses = (text.toLowerCase().match(/[^\s<>()[\],;:"“”/]+/g) ?? []).filter((a) => a.includes(".")).map((a) => a.replace(/[.]+$/, ""));
    const found = known.find((c) => c.names.some(names) || addresses.some((a) => c.emails.has(a) || (c.domain && (a === c.domain || a.endsWith(`.${c.domain}`) || a.endsWith(`@${c.domain}`)))));
    return found?.name ?? null;
  };
}

/**
 * The first client in a text who said no to AI use. Read as the person asking: one they can't open isn't found, because
 * saying that a text can't be read would tell them of a client behind a wall.
 */
export async function clientInTextWhoDeclinedAi(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, text: string, how: How = "anyWords"): Promise<string | null> {
  const declined = await db.asMember(member.userId, (q) => rows<Declined>(q, DECLINED, [member.firmId]));
  return declined.length ? (await namedIn(declined, how))(text) : null;
}
/** The same for a draft or a question, which may cite cases and use everyday words: neither names a client. */
export const clientInDraftWhoDeclinedAi = (db: SpectorDb, member: Pick<Member, "userId" | "firmId">, text: string) => clientInTextWhoDeclinedAi(db, member, text, "asClient");

/**
 * What was asked before, as it may go with a question: without the turns that name a client who said no since. `notRead`
 * says so on the screen. Read as the person asking, as above.
 */
export async function earlierToAsk<T extends { question: string }>(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, earlier: readonly T[]): Promise<{ earlier: T[]; notRead: string[] }> {
  const declined = earlier.length ? await db.asMember(member.userId, (q) => rows<Declined>(q, DECLINED, [member.firmId])) : [];
  if (!declined.length) return { earlier: [...earlier], notRead: [] };
  const named = await namedIn(declined, "asClient");
  const kept = earlier.filter((e) => named(e.question) === null);
  return { earlier: kept, notRead: kept.length < earlier.length ? [EARLIER_LEFT_OUT] : [] };
}

/**
 * Which of these texts name a client who said no to AI use. For a feature that reads records across the firm and leaves
 * those out without a word, so it's read with the server's own rights: a no counts when the person asking can't open
 * the client too.
 */
export async function textsNamingWhoDeclinedAi(db: SpectorDb, firmId: string, texts: readonly string[], how: How = "anyWords"): Promise<Set<string>> {
  const declined = texts.length ? await db.asServer((q) => rows<Declined>(q, DECLINED, [firmId])) : [];
  if (!declined.length) return new Set();
  const named = await namedIn(declined, how);
  return new Set([...new Set(texts)].filter((t) => named(t) !== null));
}

/** First words of a company's name that could be said of anything. */
const ANY_COMPANY = new Set("allied american atlantic central city coastal county eastern federal first general global golden grand great green international metro midwest national north northern pacific premier royal second south southern standard state the united universal valley west western".split(" "));

/** What stands around a last name, and isn't one. */
const AROUND_A_NAME = /^(?:the )?estate of | (?:jr|sr|ii|iii|iv|esq|md|phd)$/g;
/** "May 5" is no May Construction. */
const DATES = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/gi;

/**
 * The same for one line in somebody's own words, which name a client as people say it ("the Ridgeway call"): by the word
 * a company's name begins with or a person's last name, by somebody at theirs, or by a matter of theirs. It stops a
 * little more than it has to, and only for a client who said no.
 */
export async function clientMeantWhoDeclinedAi(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, line: string): Promise<string | null> {
  const named = await clientInTextWhoDeclinedAi(db, member, line);
  if (named) return named;
  const declined = await db.asMember(member.userId, (q) =>
    rows<{ id: string; name: string; person: boolean; others: string[] | null; people: { first: string | null; last: string }[] | null; numbers: string[] | null }>(
      q,
      `select c.id::text as id, c.name, c.kind::text = 'person' as person,
         (select array_agg(a.alias) from public.name_aliases a where a.client_id = c.id) as others,
         (select json_agg(json_build_object('first', p.first_name, 'last', p.last_name)) from public.people p where p.client_id = c.id and p.deleted_at is null and p.last_name is not null) as people,
         (select array_agg(m.number) from public.matters m where m.client_id = c.id and m.deleted_at is null) as numbers
       from public.clients c
       where c.workspace_id = $1 and c.deleted_at is null and c.ai_consent is false
       order by c.name`,
      [member.firmId],
    ),
  );
  if (!declined.length) return null;
  const own = (s: string) => plain(s.replace(/['’]s\b/g, ""));
  const said = ` ${own(line.replace(DATES, " "))} `;
  const has = (words: string) => words !== "" && said.includes(` ${words} `);
  const lastName = (name: string) => own(name).replace(AROUND_A_NAME, "").split(" ").at(-1)!;
  // "Prep Sam Reyes" is about a colleague, and not everyone called Reyes.
  const colleagues = await db.asMember(member.userId, (q) =>
    rows<{ name: string | null }>(q, "select p.display_name as name from public.workspace_members w join public.profiles p on p.id = w.user_id where w.workspace_id = $1", [member.firmId]),
  );
  const ours = new Set(colleagues.flatMap((c) => plain(c.name ?? "").split(" ")));
  const called = (c: (typeof declined)[number], name: string): boolean => {
    if (c.person || /^(?:the )?estate of /i.test(name)) return has(lastName(name));
    const [first = "", second = ""] = plain(short(name.replace(/['’]s\b/g, ""))).replace(/^the /, "").split(" ");
    // "Pacific", "Ng" and "St." begin many a name: then it takes the next word too.
    return ANY_COMPANY.has(first) || (first.length < 3 && !/\d/.test(first)) ? second !== "" && has(`${first} ${second}`) : has(first);
  };
  const found = declined.find(
    (c) =>
      [c.name, ...(c.others ?? [])].some((name) => called(c, name)) ||
      (c.people ?? []).some(({ first, last }) => has(plain(`${first ?? ""} ${last}`)) || (!ours.has(lastName(last)) && has(lastName(last)))) ||
      (c.numbers ?? []).map(plain).some(has),
  );
  if (found) return found.name;
  // "The lease renewal call": the matter nearest to the line, or one of those as near, is theirs. One word that many a
  // matter's name has ("lease") is near none.
  const words = matterWords(said).filter((w) => !ours.has(w));
  if (!words.length) return null;
  const matters = await db.asMember(member.userId, (q) =>
    rows<{ clientId: string; name: string; number: string; clientName: string; also: string[] | null }>(
      q,
      `select c.id::text as "clientId", m.name, m.number, c.name as "clientName", (select array_agg(a.alias) from public.name_aliases a where a.client_id = c.id) as also
       from public.matters m join public.clients c on c.id = m.client_id
       where m.workspace_id = $1 and m.deleted_at is null and c.deleted_at is null and exists (select 1 from unnest($2::text[]) w where position(w in m.search_text || ' ' || c.name_folded) > 0)`,
      [member.firmId, words],
    ),
  );
  const { near } = nearestMatters(words, matters.map((m) => ({ ...m, also: m.also ?? [] })));
  const byItsName = near.filter((m) => {
    const { shared, telling } = nearestMatters(words, [{ name: m.name, number: "", clientName: "", also: [] }]);
    return telling || shared > 1;
  });
  return declined.find((c) => byItsName.some((m) => m.clientId === c.id))?.name ?? null;
}

/**
 * The firm's clients who said no, with the records merged into them: what was read of one of those was read of the
 * client kept. One that was merged away goes by the client it was merged into.
 */
const DECLINED_IDS = `declined as (
    select c.id from public.clients c
    where c.workspace_id = $1 and c.ai_consent is false
      and not (c.deleted_at is not null and exists (select 1 from public.record_merges r where r.object = 'client' and r.merged_id = c.id))
    union select r.merged_id from public.record_merges r join declined d on d.id = r.kept_id where r.object = 'client'
  ),
  theirs as (select m.id from public.matters m join declined d on d.id = m.client_id)`;

/**
 * Which of these records are of a client who said no to AI use, whatever kind each is: the client, a matter, a
 * document, an agreement or an event of theirs, or a person at theirs. Read with the server's own rights, as above.
 */
export async function recordsOfClientsWhoDeclinedAi(db: SpectorDb, firmId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const found = await db.asServer((q) =>
    rows<{ id: string }>(
      q,
      `with recursive ${DECLINED_IDS}
       select id from declined where id = any($2::uuid[])
       union select id from theirs where id = any($2::uuid[])
       union select x.id from public.documents x join declined d on d.id = x.client_id where x.id = any($2::uuid[])
       union select a.id from public.agreements a join declined d on d.id = a.client_id where a.id = any($2::uuid[])
       union select e.id from public.events e where e.id = any($2::uuid[]) and (e.client_id in (select id from declined) or e.matter_id in (select id from theirs))
       union select p.id from public.people p join declined d on d.id = p.client_id where p.id = any($2::uuid[])`,
      [firmId, [...new Set(ids)]],
    ),
  );
  return new Set(found.map((r) => r.id));
}

/**
 * Those of these records a model may be given: none of a client who said no to AI use, and none whose words name one.
 * For what Spector finds across the firm by itself, and leaves out without a word.
 */
export async function withoutClientsWhoDeclinedAi<T>(db: SpectorDb, firmId: string, found: readonly T[], of: (record: T) => { id: string; says: string }): Promise<T[]> {
  if (!found.length) return [];
  const each = found.map((record) => ({ record, ...of(record) }));
  const [theirs, naming] = [await recordsOfClientsWhoDeclinedAi(db, firmId, each.map((e) => e.id)), await textsNamingWhoDeclinedAi(db, firmId, each.map((e) => e.says), "asClient")];
  return each.filter((e) => !theirs.has(e.id) && !naming.has(e.says)).map((e) => e.record);
}

/** Which of these clients are a party on a matter of a client who said no to AI use: what they are to it is of that matter. */
export async function clientsOnMattersOfWhoDeclinedAi(db: SpectorDb, firmId: string, clientIds: readonly string[]): Promise<Set<string>> {
  if (!clientIds.length) return new Set();
  const found = await db.asServer((q) =>
    rows<{ id: string }>(q, `with recursive ${DECLINED_IDS} select distinct mp.client_id as id from public.matter_parties mp join theirs t on t.id = mp.matter_id where mp.client_id = any($2::uuid[])`, [firmId, [...new Set(clientIds)]]),
  );
  return new Set(found.map((r) => r.id));
}

/**
 * How long after a client's page says it was changed something may still have been looked through before the change was
 * there to see: a change is dated from when its saving began, and a chat's question runs for five minutes at most.
 */
const SETTLES = "interval '5 minutes'";

/**
 * Whether any client of the firm said no to AI use. With `since`, one whose page was changed from then on: what was
 * looked through for their name before that may have it.
 */
export async function anyoneDeclinedAi(db: SpectorDb, firmId: string, since: string | null = null): Promise<boolean> {
  const found = await db.asServer((q) =>
    rows(q, `select 1 from public.clients where workspace_id = $1 and ai_consent is false and ($2::timestamptz is null or updated_at + ${SETTLES} >= $2::timestamptz) limit 1`, [firmId, since]),
  );
  return found.length > 0;
}

/**
 * The files kept with the firm's chats from before a client who said no to AI use was last changed (`anyoneDeclinedAi`
 * with `since`), by their references: their text isn't here to look for the client's name in. Any change to the client's
 * page counts and not only the choice, since a new name, email or website is one more to look for. Read with the server's own
 * rights, for the server only.
 */
export async function chatFilesFromBeforeADecline(db: SpectorDb, firmId: string): Promise<string[]> {
  const found = await db.asServer((q) =>
    rows<{ ref: string }>(
      q,
      `select d.file_ref as ref from public.conversation_documents d
       where d.workspace_id = $1 and d.file_ref <> $2
         and d.created_at <= (select max(c.updated_at) + ${SETTLES} from public.clients c where c.workspace_id = $1 and c.ai_consent is false)
       order by d.created_at, d.id`,
      [firmId, TAKEN_OUT],
    ),
  );
  return found.map((r) => r.ref);
}

/**
 * Which of these chats are of a client who said no to AI use, and how: "filed" on them (or on a matter or an agreement
 * of theirs), or "read", since an answer in it read their records or was made from a chat that did. What a chat holds is
 * given to the model with its next question, so none of these goes on. Read with the server's own rights, as above.
 */
export async function chatsOfClientsWhoDeclinedAi(db: SpectorDb, firmId: string, chatIds: readonly string[]): Promise<Map<string, "filed" | "read">> {
  // Most firms have none, and then no chat is looked at.
  if (!chatIds.length || !(await anyoneDeclinedAi(db, firmId))) return new Map();
  const found = await db.asServer((q) =>
    rows<{ id: string; filed: boolean }>(
      q,
      `with recursive ${DECLINED_IDS},
       made_of as (
         select c.id as chat, c.id as part from public.conversations c where c.workspace_id = $1 and c.id = any($2::uuid[])
         union
         select t.chat, r.id from made_of t join public.messages ms on ms.conversation_id = t.part cross join lateral unnest(ms.recalled_from) r(id)
       ),
       parts as (select distinct part as id from made_of),
       filed as (
         select c.id from parts join public.conversations c on c.id = parts.id left join public.agreements a on a.id = c.agreement_id
         where c.client_id in (select id from declined) or a.client_id in (select id from declined) or c.matter_id in (select id from theirs)
       ),
       read as (
         select r.conversation_id as id from parts join public.conversation_reads r on r.conversation_id = parts.id
         where r.client_id in (select id from declined) or r.matter_id in (select id from theirs)
         union
         select ms.conversation_id from parts join public.messages ms on ms.conversation_id = parts.id
         cross join lateral jsonb_array_elements(case when jsonb_typeof(ms.content->'reads') = 'array' then ms.content->'reads' else '[]'::jsonb end) x
         join public.documents doc on doc.id::text = x->>'id'
         where doc.client_id in (select id from declined)
       )
       select t.chat as id, bool_or(t.chat = t.part and t.part in (select id from filed)) as filed
       from made_of t where t.part in (select id from filed union select id from read)
       group by t.chat`,
      [firmId, [...new Set(chatIds)]],
    ),
  );
  return new Map(found.map((r) => [r.id, r.filed ? "filed" : "read"]));
}

/* ───────────────────────── a name in a cited case, and an everyday word ───────────────────────── */

/** Between two words of a citation: a line may end there, and a paragraph may not. */
const GAP = String.raw`(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*)`;
/** What begins another sentence, and isn't a party's word: "Ortiz. See Smith". */
const NEXT_SENTENCE = String.raw`(?:See|In|But|Cf|Accord|Under|We|Our|This|That|It|As|Also|Compare|Id|For|When|If|Here|There|Then|And|You|I)(?![\p{L}\p{N}])`;
/** A party as a citation names it: its capitalised words, with the small ones between them. */
const PARTY = String.raw`\p{Lu}[\p{L}\p{N}.'’&-]{0,40}(?:,?${GAP}(?!${NEXT_SENTENCE})(?:\p{Lu}[\p{L}\p{N}.'’&-]{0,40}|&|of|the|and|for|ex|rel\.|et|al\.)){0,11}`;
/** What may follow a name and still be a part of it. */
const ENDED = String.raw`\.?(?:,?${GAP}(?:L\.?L\.?C|Inc|Incorporated|Co|Corp|Corporation|Company|Ltd|Limited|L\.?L\.?P|L\.?P|P\.?L\.?L\.?C|P\.?C|plc)\b\.?){0,3}(?:,?${GAP}et${GAP}al\.?)?`;
const STATES =
  "Ala|Alaska|Ariz|Ark|Cal|Colo|Conn|Del|Fla|Ga|Haw|Idaho|Ill|Ind|Iowa|Kan|Ky|La|Mass|Md|Me|Mich|Minn|Miss|Mo|Mont|N\\.\\s?C|N\\.\\s?D|N\\.\\s?H|N\\.\\s?J|N\\.\\s?M|N\\.\\s?Y|Neb|Nev|Ohio(?:\\s?St)?|Okla|Or|Pa|R\\.\\s?I|S\\.\\s?C|S\\.\\s?D|Tenn|Tex|Utah|Va|Vt|W\\.\\s?Va|Wash|Wis|Wyo";
/** The reporters most cited, as The Bluebook writes them, and the two databases. */
const REPORTER = String.raw`(?:U\.\s?S\.|S\.\s?Ct\.|L\.\s?Ed\.(?:\s?2d)?|F\.(?:\s?(?:2d|3d|4th))?|F\.\s?Supp\.(?:\s?[23]d)?|F\.\s?App[’']x|F\.R\.D\.|B\.R\.|Fed\.\s?Cl\.|T\.C\.|(?:A|P|So|N\.\s?E|N\.\s?W|S\.\s?E|S\.\s?W|N\.\s?Y\.\s?S|A\.\s?D|(?:${STATES})(?:\.?\s?(?:App|Super|Misc|Ct\.\s?App|Rptr)(?:\.\s?(?:Ct|Div))?)?)\.?(?:\s?(?:2d|3d|4th|5th))?|(?:U\.S\.(?:\s?Dist\.|\s?App\.)?\s)?LEXIS|WL)`;
/** Where a case is reported, after its name. One with its docket number alone may be the client's own: it isn't one of these. */
const REPORTED = String.raw`,${GAP}(?:No\.${GAP}[^\s,]{1,30},${GAP})?\d{1,4}${GAP}${REPORTER}`;
const PAGE = String.raw`${GAP}(?:at${GAP})?\d{1,7}(?![\p{L}\p{N}])`;
const BEFORE_V = new RegExp(`^${ENDED}${GAP}vs?\\.?${GAP}${PARTY}${REPORTED}${PAGE}`, "u");
const AFTER_V = new RegExp(`^${ENDED}${REPORTED}${PAGE}`, "u");
/** "Ford Motor Co., 592 U.S. at 352". */
const CITED_AGAIN = new RegExp(`^${ENDED}${REPORTED}${GAP}at${GAP}\\d`, "u");
const V = new RegExp(`(?:(?<![\\p{L}\\p{N}])vs?\\.?|\\b(?:In${GAP}re|Ex${GAP}parte|Matter${GAP}of))${GAP}(?:[Tt]he${GAP})?$`, "u");

/** Whether every place a text has a name is a party of a case it cites: "Ford Motor Co. v. Montana, 592 U.S. 351". */
function onlyCited(text: string, { whole, less }: Name): boolean {
  const written = [whole, less].filter((n) => n.includes(" ") || n === whole).map((n) => n.split(" ").join("[^\\p{L}\\p{N}]{1,8}"));
  const places = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...new Set(written)].join("|")})(?![\\p{L}\\p{N}])`, "giu"))];
  // Said in letters that aren't these, as with an accent: not known to be cited.
  if (!places.length) return false;
  return places.every((m) => {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 500);
    return BEFORE_V.test(after) || CITED_AGAIN.test(after) || (V.test(text.slice(Math.max(0, m.index - 20), m.index)) && AFTER_V.test(after));
  });
}

let dictionary: Promise<string> | null = null;
/**
 * Which of these words, each a client's whole name, are words of the language too: "target". One of those names a client
 * only with its ending, alone on a line, or by their website or an email; their records are left out all the same. By
 * the dictionary the page spells with; when it can't be read, no word is known to be one.
 */
async function everydayWords(words: readonly string[]): Promise<Set<string>> {
  if (!words.length) return new Set();
  dictionary ??= readFile(join(process.cwd(), "public/spelling/en-US.dic"), "utf8");
  const all = await dictionary.catch((err: unknown) => {
    dictionary = null;
    console.error("[spector] Couldn't read the dictionary", (err as Error)?.name);
    return "";
  });
  return new Set(words.filter((w) => all.includes(`\n${w}/`) || all.includes(`\n${w}\n`)));
}

/** Whether a call's or a meeting's notes can be tidied as they're logged: not for a client who said no. The route checks again. */
export const canTidyNotes = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-log");
/** Whether the Email button on a record opens a draft Spector can write: the same. */
export const canDraftFollowUp = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-follow-up");
/** Whether a stalled matter offers a next step: the same. */
export const canSuggestNextStep = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-next-step");
