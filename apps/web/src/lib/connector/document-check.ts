import "server-only";
import { checkMatterFacts, ModelRouter, type MatterFactSource, type MatterFactsResult, type StructuredModel } from "@spector/brain";
import type { ConnectorLink } from "@spector/db";
import { fixtureModeEnabled } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { chooseAppSpendStore, productionLiveRefusal } from "@/lib/shared-stores";
import { flushWorkLog, workLogged } from "@/lib/work-log";
import { matterContext, type MatterAnswer, type MatterChoice, type MatterContext, type MatterContextDeps } from "./matter-context";
import { startConnectorCheck, type ConnectorAnswer, type RunsDeps } from "./runs";

type Env = Record<string, string | undefined>;

/**
 * `check_document`: `check_draft`'s check, and, when a matter is named, the draft's statements of fact compared
 * with that matter's own sources (`checkMatterFacts`). The comparison starts only once the check has started, so
 * it is under the same daily caps, and it runs beside the check, not after it.
 *
 * The comparison's result is given in this answer and is not kept: a check read again later with `get_check`
 * carries the citations only.
 */
export interface FactsAnswer {
  matter: string;
  sample: boolean;
  result: MatterFactsResult;
}

export type DocumentAnswer =
  | { kind: "message"; text: string }
  /** The matter named was not one matter: which to pick from. Nothing was started. */
  | { kind: "choose"; pick: Extract<MatterAnswer, { kind: "choose" }> }
  | { kind: "document"; check: Extract<ConnectorAnswer, { kind: "findings" }>; facts?: FactsAnswer };

export interface FactModel {
  model: StructuredModel;
  /** Waits for the call's work log row, where there is one. */
  done(): Promise<void>;
}

export interface DocumentDeps {
  runs: RunsDeps;
  matters: MatterContextDeps;
  /** The model that compares, logged as the member where there is one; null where no comparison can run. */
  factModel(member: { userId: string; firmId: string } | null, matterId: string): Promise<FactModel | null>;
  /** How long the comparison may take before it is given up on. */
  factsTimeoutMs: number;
}

/** A matter's context as the sources a draft is compared with, each labelled as a lawyer would name it. */
export function factSources(c: MatterContext): MatterFactSource[] {
  const out: MatterFactSource[] = [];
  const add = (label: string, text: string) => text.trim() && out.push({ id: `S${out.length + 1}`, label, text });
  const m = c.matter;
  add("Matter details", [`Matter: ${m.name}`, m.number ? `Number: ${m.number}` : "", `Client: ${m.clientName}`, m.jurisdiction ? `Jurisdiction: ${m.jurisdiction}` : ""].filter(Boolean).join(". "));
  if (m.summary) add("Matter summary", m.summary);
  for (const p of c.parties) add("Parties", `${p.name}: ${p.role}`);
  for (const f of c.facts) add(`Fact sheet: ${f.label}`, `${f.label}: ${f.value}`);
  for (const a of c.agreements) for (const t of a.terms) add(`Agreement: ${a.title}`, t);
  for (const d of c.dates) add("Calendar", `${d.on}: ${d.title} (${d.kind})${d.note ? `. ${d.note}` : ""}`);
  for (const n of c.notes) add(`Note of ${n.on}: ${n.title}`, n.text);
  for (const p of c.passages) add(`${p.file}, page ${p.page}`, p.text);
  return out;
}

/** How much of the draft the record is searched with. */
export const DRAFT_QUERY_CHARS = 4000;

const UNAVAILABLE: MatterFactsResult = { status: "unavailable" };

/** The comparison, never throwing and never running past its time: a failure is `unavailable`, not a clean result. */
async function compare(deps: DocumentDeps, link: ConnectorLink, context: MatterContext, draft: string, stop: AbortController): Promise<MatterFactsResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // The time allowed covers getting the model too.
    const late = new Promise<MatterFactsResult>((resolve) => {
      timer = setTimeout(() => {
        stop.abort();
        resolve(UNAVAILABLE);
      }, deps.factsTimeoutMs);
    });
    const member = link.kind === "member" && link.ownerId && link.firmId ? { userId: link.ownerId, firmId: link.firmId } : null;
    const run = async (): Promise<MatterFactsResult> => {
      const made = await deps.factModel(member, context.matter.id);
      if (!made || stop.signal.aborted) return UNAVAILABLE;
      const ids = member && !context.sample ? { firmId: member.firmId, memberId: member.userId, matterId: context.matter.id } : {};
      const result = await checkMatterFacts({ draft, sources: factSources(context), context: ids, signal: stop.signal }, made.model);
      await made.done().catch(() => undefined);
      return result;
    };
    return await Promise.race([run().catch(() => UNAVAILABLE), late]);
  } catch {
    return UNAVAILABLE;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function checkDocument(deps: DocumentDeps, link: ConnectorLink, text: string, matter: string | undefined): Promise<DocumentAnswer> {
  const draft = typeof text === "string" ? text.trim() : "";
  let context: MatterContext | null = null;
  if (typeof matter === "string" && matter.trim() && draft) {
    // The draft is the question: the record pages that share its words are among the sources.
    const opened = await matterContext(deps.matters, link, matter, draft, DRAFT_QUERY_CHARS);
    if (opened.kind === "message") return opened;
    if (opened.kind === "choose") return { kind: "choose", pick: opened };
    context = opened.context;
  }
  let facts: Promise<MatterFactsResult> | undefined;
  const stop = new AbortController();
  const check = await startConnectorCheck(deps.runs, link, text, context ? () => void (facts = compare(deps, link, context, draft, stop)) : undefined);
  if (check.kind === "message") {
    // The check could not be read after it started: the comparison is stopped, not left running unseen.
    stop.abort();
    return check;
  }
  if (!context) return { kind: "document", check };
  return { kind: "document", check, facts: { matter: context.matter.name, sample: context.sample, result: facts ? await facts : UNAVAILABLE } };
}

const choiceLine = (m: MatterChoice) => `- ${m.name}${m.number ? ` (${m.number})` : ""}, ${m.clientName}`;

/** The pick list for `check_document`: nothing was checked yet. */
export function pickText(pick: Extract<MatterAnswer, { kind: "choose" }>): string {
  const lead = pick.why === "several" ? `More than one matter matches "${pick.asked}". Ask the lawyer which one.` : `No matter matches "${pick.asked}". These are the most recent.`;
  return [lead, ...pick.matters.map(choiceLine), "Nothing was checked. Call check_document again with the matter's name or number, or without a matter to check the citations alone."].join("\n");
}

export const FACTS_NOT_PROOF = "That is not proof the facts are right: only those sources were read.";

/** The comparison in words. */
export function factsText(f: FactsAnswer): string {
  const head = `Facts against the matter: ${f.matter}${f.sample ? " (Spector's sample matter; it is made up)" : ""}`;
  const r = f.result;
  if (r.status === "unavailable") return [head, "Spector could not compare the draft with this matter's facts right now. The citations were still checked. Nothing here says the facts are right."].join("\n");
  const read = `Spector compared the draft with ${r.sourcesRead} ${r.sourcesRead === 1 ? "source" : "sources"} from this matter`;
  const part = r.partial ? " The draft or the matter's file was too long to read whole, so part was not compared." : "";
  if (r.conflicts.length === 0) return [head, `${read} and found no statement they contradict. ${FACTS_NOT_PROOF}${part}`].join("\n");
  const n = r.conflicts.length;
  return [
    head,
    `${read} and found ${n} ${n === 1 ? "statement" : "statements"} a source contradicts. Show each to the lawyer with both wordings. Do not pick a side or change the draft's facts yourself.${part}`,
    ...r.conflicts.flatMap((c, i) => [`${i + 1}. The draft says: "${c.draftQuote}"`, `   The matter says (${c.sourceLabel}): "${c.sourceQuote}"`, `   What differs: ${c.reason}`]),
    `Statements with no conflict were not verified. ${FACTS_NOT_PROOF}`,
  ].join("\n");
}

/** The live comparison model: none in fixture mode (nothing is paid for there) or where production is not ready. */
export function factModelFromEnv(env: Env): DocumentDeps["factModel"] {
  return async (member, matterId) => {
    if (fixtureModeEnabled(env)) return null;
    if ((await productionLiveRefusal(env)) !== null) return null;
    chooseAppSpendStore(env);
    const db = member ? await firmDbFromEnv(env) : null;
    if (member && db) {
      const logged = workLogged(new ModelRouter(), db, { firmId: member.firmId, memberId: member.userId, matterId });
      // Bounded: a stalled log write never holds the answer.
      return { model: logged, done: () => flushWorkLog(logged) };
    }
    return { model: new ModelRouter(), done: async () => undefined };
  };
}
