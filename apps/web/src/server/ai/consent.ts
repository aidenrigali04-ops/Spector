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

/** First words of a company's name that could be said of anything. */
const ANY_COMPANY = new Set("allied american atlantic central city coastal county eastern federal first general global golden grand great green international metro midwest national north northern pacific premier royal second south southern standard state the united universal valley west western".split(" "));

/**
 * The same for one line in somebody's own words, which name a client as people say it ("the Ridgeway call"): by the word
 * a company's name begins with or a person's last name, by somebody at theirs, or by a matter of theirs. It stops a
 * little more than it has to, and only for a client who said no.
 */
export async function clientMeantWhoDeclinedAi(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, line: string): Promise<string | null> {
  const named = await clientInTextWhoDeclinedAi(db, member, line);
  if (named) return named;
  const declined = await db.asMember(member.userId, (q) =>
    rows<{ name: string; person: boolean; others: string[] | null; people: string[] | null; matters: string[] | null }>(
      q,
      `select c.name, c.kind::text = 'person' as person,
         (select array_agg(a.alias) from public.name_aliases a where a.client_id = c.id) as others,
         (select array_agg(p.first_name || ' ' || p.last_name) from public.people p where p.client_id = c.id and p.deleted_at is null and p.last_name is not null) as people,
         (select array_agg(n) from public.matters m cross join lateral unnest(array[m.name, m.number]) n where m.client_id = c.id and m.deleted_at is null) as matters
       from public.clients c
       where c.workspace_id = $1 and c.deleted_at is null and c.ai_consent is false
       order by c.name`,
      [member.firmId],
    ),
  );
  const said = ` ${plain(line.replace(/['’]s\b/g, ""))} `;
  const has = (words: string) => words !== "" && said.includes(` ${words} `);
  const found = declined.find((c) => {
    const known = [c.name, ...(c.others ?? [])].map((name) => {
      const its = short(name).replace(/^the /, "").split(" ");
      return c.person ? its.at(-1)! : its[0]!;
    });
    return (
      known.some((word) => word.length > 2 && !ANY_COMPANY.has(word) && has(word)) ||
      // One word ("Lease") could be any matter's.
      [...(c.people ?? []), ...(c.matters ?? [])].map(plain).some((name) => name.includes(" ") && has(name))
    );
  });
  return found?.name ?? null;
}

/** Whether a call's or a meeting's notes can be tidied as they're logged: not for a client who said no. The route checks again. */
export const canTidyNotes = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-log");
/** Whether the Email button on a record opens a draft Spector can write: the same. */
export const canDraftFollowUp = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-follow-up");
/** Whether a stalled matter offers a next step: the same. */
export const canSuggestNextStep = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-next-step");
