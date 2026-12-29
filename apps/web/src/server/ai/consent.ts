import "server-only";
import { fold } from "@spector/core";
import type { SpectorDb } from "@spector/db";
import { aiFeatureOn } from "@/lib/ai-features";
import type { Member } from "@/lib/member";
import { rows } from "../sql";

export const AI_DECLINED_COPY = "This client declined AI use, so Spector doesn't read their records. It's under AI use on the client's page.";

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

const plain = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** A name without the ending a letterhead may leave out ("LLC"). */
const short = (name: string) => plain(name).replace(/( (?:llc|l l c|inc|incorporated|co|corp|corporation|company|ltd|limited|llp|lp|pllc|pc|plc))+$/, "");

/** Whether a text says a name. One word without its ending could be any word, so it has to be a line of its own. */
const says = (text: string) => {
  const said = ` ${plain(text)} `;
  const lines = new Set(text.split(/[\n\r\t|•·]+/).map(plain));
  return ({ whole, less }: { whole: string; less: string }): boolean => whole !== "" && (said.includes(` ${whole} `) || (less.includes(" ") ? said.includes(` ${less} `) : lines.has(less)));
};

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

/** The first of these clients a text names: by any name they go by, their website, or an email of theirs or of someone at theirs. */
function namedIn(declined: readonly Declined[]): (text: string) => string | null {
  const known = declined.map((c) => ({ ...c, names: [c.name, ...(c.names ?? [])].map((n) => ({ whole: plain(n), less: short(n) })), emails: new Set((c.emails ?? []).map((e) => e.toLowerCase())) }));
  return (text) => {
    const said = says(text);
    const addresses = (text.toLowerCase().match(/[^\s<>()[\],;:"“”/]+\.[^\s<>()[\],;:"“”/]+/g) ?? []).map((a) => a.replace(/[.]+$/, ""));
    const found = known.find((c) => c.names.some(said) || addresses.some((a) => c.emails.has(a) || (c.domain && (a === c.domain || a.endsWith(`.${c.domain}`) || a.endsWith(`@${c.domain}`)))));
    return found?.name ?? null;
  };
}

/**
 * The first client in a text who said no to AI use. Read as the person asking: one they can't open isn't found, because
 * saying that a text can't be read would tell them of a client behind a wall.
 */
export async function clientInTextWhoDeclinedAi(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, text: string): Promise<string | null> {
  const declined = await db.asMember(member.userId, (q) => rows<Declined>(q, DECLINED, [member.firmId]));
  return declined.length ? namedIn(declined)(text) : null;
}

/**
 * Which of these texts name a client who said no to AI use. For a feature that reads records across the firm and leaves
 * those out without a word, so it's read with the server's own rights: a no counts when the person asking can't open
 * the client too.
 */
export async function textsNamingWhoDeclinedAi(db: SpectorDb, firmId: string, texts: readonly string[]): Promise<Set<string>> {
  const declined = texts.length ? await db.asServer((q) => rows<Declined>(q, DECLINED, [firmId])) : [];
  if (!declined.length) return new Set();
  const named = namedIn(declined);
  return new Set([...new Set(texts)].filter((t) => named(t) !== null));
}

/** The firm's clients who said no, with the records merged into them: what was read of one of those was read of the client kept. */
const DECLINED_IDS = `declined as (
    select c.id from public.clients c where c.workspace_id = $1 and c.ai_consent is false
    union select r.merged_id from public.record_merges r join declined d on d.id = r.kept_id where r.object = 'client'
  )`;

/**
 * Which of these records are of a client who said no to AI use, whatever kind each is: the client, a matter, a document
 * or an agreement of theirs, or a person at theirs. Read with the server's own rights, as above.
 */
export async function recordsOfClientsWhoDeclinedAi(db: SpectorDb, firmId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const found = await db.asServer((q) =>
    rows<{ id: string }>(
      q,
      `with recursive ${DECLINED_IDS}
       select id from declined where id = any($2::uuid[])
       union select m.id from public.matters m join declined d on d.id = m.client_id where m.id = any($2::uuid[])
       union select x.id from public.documents x join declined d on d.id = x.client_id where x.id = any($2::uuid[])
       union select a.id from public.agreements a join declined d on d.id = a.client_id where a.id = any($2::uuid[])
       union select p.id from public.people p join declined d on d.id = p.client_id where p.id = any($2::uuid[])`,
      [firmId, [...new Set(ids)]],
    ),
  );
  return new Set(found.map((r) => r.id));
}

/**
 * The firm's chats that are of a client who said no to AI use, and how: "filed" on them (or on a matter or an agreement
 * of theirs), or "read", since an answer in it read their records or was made from a chat that did. What a chat holds is
 * given to the model with its next question, so none of these goes on. Read with the server's own rights, as above.
 */
export async function chatsOfClientsWhoDeclinedAi(db: SpectorDb, firmId: string): Promise<Map<string, "filed" | "read">> {
  const found = await db.asServer(async (q) => {
    // Most firms have none, and then no chat is looked at.
    if (!(await rows(q, "select 1 from public.clients where workspace_id = $1 and ai_consent is false limit 1", [firmId])).length) return [];
    return rows<{ id: string; filed: boolean }>(
      q,
      `with recursive ${DECLINED_IDS},
       theirs as (select m.id from public.matters m join declined d on d.id = m.client_id),
       filed as (
         select c.id from public.conversations c left join public.agreements a on a.id = c.agreement_id
         where c.workspace_id = $1 and (c.client_id in (select id from declined) or a.client_id in (select id from declined) or c.matter_id in (select id from theirs))
       ),
       read as (
         select r.conversation_id as id from public.conversation_reads r
         where r.workspace_id = $1 and (r.client_id in (select id from declined) or r.matter_id in (select id from theirs))
         union
         select ms.conversation_id from public.messages ms
         cross join lateral jsonb_array_elements(case when jsonb_typeof(ms.content->'reads') = 'array' then ms.content->'reads' else '[]'::jsonb end) x
         join public.documents doc on doc.id::text = x->>'id'
         where ms.workspace_id = $1 and doc.client_id in (select id from declined)
       ),
       reached as (
         select id from (select id from filed union select id from read) first
         union
         select ms.conversation_id from reached t join public.messages ms on ms.workspace_id = $1 and t.id = any(ms.recalled_from)
       )
       select t.id, t.id in (select id from filed) as filed from reached t`,
      [firmId],
    );
  });
  return new Map(found.map((r) => [r.id, r.filed ? "filed" : "read"]));
}

/** A party as a citation names it: its capitalised words, with the small ones between them. */
const PARTY = String.raw`\p{Lu}[\p{L}\p{N}.'’&-]*(?:,?\s+(?:\p{Lu}[\p{L}\p{N}.'’&-]*|&|of|the|and|for|ex|rel\.|et|al\.)){0,11}`;
/** The reporters most cited, as The Bluebook writes them, and the two databases. */
const REPORTER = String.raw`(?:U\.\s?S\.|S\.\s?Ct\.|L\.\s?Ed\.(?:\s?2d)?|F\.(?:\s?(?:2d|3d|4th))?|F\.\s?Supp\.(?:\s?[23]d)?|F\.\s?App[’']x|F\.R\.D\.|B\.R\.|Fed\.\s?Cl\.|T\.C\.|(?:A|P|So|N\.\s?E|N\.\s?W|S\.\s?E|S\.\s?W|N\.\s?Y\.\s?S|A\.\s?D|N\.\s?Y|Cal|Cal\.\s?App|Cal\.\s?Rptr|Ill|Mass|Ohio\s?St)\.?(?:\s?(?:2d|3d|4th|5th))?|(?:U\.S\.(?:\s?Dist\.|\s?App\.)?\s)?LEXIS|WL)`;
const CITED_CASE = new RegExp(String.raw`(?:${PARTY}\s+v\.?\s+)?${PARTY},\s+\d{1,4}\s+${REPORTER}\s+(?:at\s+)?\d{1,7}(?![\p{L}\p{N}])`, "gu");
/** A text without the cases it cites ("Ford Motor Co. v. Montana, 592 U.S. 351"): a case is no client, whoever its parties are. */
export const withoutCitedCases = (text: string): string => text.replace(CITED_CASE, " … ");

/** `clientInTextWhoDeclinedAi`, for a draft or a question: the cases it cites aren't read for names. */
export const clientInDraftWhoDeclinedAi = (db: SpectorDb, member: Pick<Member, "userId" | "firmId">, text: string) => clientInTextWhoDeclinedAi(db, member, withoutCitedCases(text));

/** Whether a call's or a meeting's notes can be tidied as they're logged: not for a client who said no. The route checks again. */
export const canTidyNotes = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-log");
/** Whether the Email button on a record opens a draft Spector can write: the same. */
export const canDraftFollowUp = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-follow-up");
/** Whether a stalled matter offers a next step: the same. */
export const canSuggestNextStep = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-next-step");
