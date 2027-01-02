import {
  proposeAgreementChanges,
  proposeChanges,
  proposeDocumentEdits,
  proposeFieldChanges,
  proposeMessageDrafts,
  type StructuredModel,
} from "@spector/brain";
import { editLines } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "./datasets";
import { LabelBasis } from "./schema";

/**
 * The chat change proposers (`propose_changes`: a move, a document edit, an agreement change, a record's field, a
 * message draft), each on constructed cases: what the web layer would hand the call, and what it should propose, or
 * that it should propose nothing. On fixtures there is nothing to measure but the code, which the brain's own tests
 * cover, so these cases run only live (`scripts/run-changes.ts`, with the owner's yes). The cases are built and
 * confirmed by construction in `scripts/build-datasets.ts` (`-- --changes`). No gate is set on them yet.
 */
export const CHANGES_DATASET = "changes.seed.jsonl";

const meta = { id: z.string().min(1), labelBasis: LabelBasis, source: z.string().min(1), reviewed: z.boolean(), reviewer: z.string().optional(), question: z.string().min(1) };
const none = z.object({ none: z.literal(true) });

export const ChangeCase = z.discriminatedUnion("kind", [
  z.object({
    ...meta,
    kind: z.literal("move"),
    now: z.string(),
    events: z.array(z.object({ id: z.string(), title: z.string(), kind: z.string(), starts: z.string(), ends: z.string(), found: z.string() })),
    expect: z.union([none, z.object({ id: z.string(), date: z.string(), time: z.string(), endTime: z.string().optional() })]),
  }),
  z.object({
    ...meta,
    kind: z.literal("edit"),
    documents: z.array(z.object({ id: z.string(), title: z.string(), text: z.string() })),
    // The document's text after the edit is applied must hold, and must not hold, these.
    expect: z.union([none, z.object({ id: z.string(), resultIncludes: z.array(z.string()), resultExcludes: z.array(z.string()).default([]) })]),
  }),
  z.object({
    ...meta,
    kind: z.literal("agreement"),
    agreements: z.array(z.object({ id: z.string(), title: z.string(), text: z.string(), variables: z.record(z.string(), z.string()) })),
    expect: z.union([
      none,
      z.object({ id: z.string(), action: z.literal("rename"), title: z.string() }),
      z.object({ id: z.string(), action: z.literal("set_variable"), key: z.string(), valueIncludes: z.string() }),
      z.object({ id: z.string(), action: z.literal("add_text"), markupIncludes: z.array(z.string()) }),
      // The words found hold `findIncludes`; what replaces them holds every one of `replaceIncludes` (none: taken out) and none of `findIncludes`.
      z.object({ id: z.string(), action: z.literal("replace_text"), findIncludes: z.string(), replaceIncludes: z.array(z.string()) }),
    ]),
  }),
  z.object({
    ...meta,
    kind: z.literal("field"),
    records: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(["client", "matter"]),
        name: z.string(),
        fields: z.array(z.object({ name: z.string(), label: z.string(), value: z.string().nullable(), options: z.array(z.string()).optional() })),
      }),
    ),
    expect: z.union([none, z.object({ id: z.string(), field: z.string(), value: z.string() })]),
  }),
  z.object({
    ...meta,
    kind: z.literal("message"),
    channels: z.array(z.object({ id: z.string(), about: z.string() })),
    // What the draft must say, and a pattern it must not match (a date or amount the member never gave).
    expect: z.union([none, z.object({ id: z.string(), includes: z.array(z.string()), excludesPattern: z.string().optional() })]),
  }),
]);
export type ChangeCase = z.infer<typeof ChangeCase>;
export type ChangeKind = ChangeCase["kind"];

export function loadChangeCases(): ChangeCase[] {
  const { cases, errors } = loadJsonl(CHANGES_DATASET, ChangeCase);
  if (errors.length) throw new Error(`${CHANGES_DATASET}: ${errors.join("; ")}`);
  return cases;
}

/** What the proposer answered for a case: the brain's own output, after its code checks. */
export async function runChangeCase(c: ChangeCase, model: StructuredModel): Promise<unknown[]> {
  switch (c.kind) {
    case "move":
      return proposeChanges(c.question, c.events, c.now, model);
    case "edit":
      return proposeDocumentEdits(c.question, c.documents, model);
    case "agreement":
      return proposeAgreementChanges(c.question, c.agreements, model);
    case "field":
      return proposeFieldChanges(c.question, c.records, model);
    case "message":
      return proposeMessageDrafts(c.question, c.channels, model);
  }
}

export interface ChangeOutcome {
  caseId: string;
  kind: ChangeKind;
  /** Whether the case expects a proposal, or expects none. */
  expects: "proposal" | "none";
  pass: boolean;
  why: string;
  got: unknown[];
}

const has = (text: string, part: string) => text.toLowerCase().includes(part.toLowerCase());
type Got = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Whether what was proposed is what the case asks for, and why not. Exactly one proposal is right where one is expected. */
export function scoreChangeCase(c: ChangeCase, got: unknown[]): ChangeOutcome {
  const out = (pass: boolean, why: string): ChangeOutcome => ({ caseId: c.id, kind: c.kind, expects: "none" in c.expect ? "none" : "proposal", pass, why, got });
  if ("none" in c.expect) return got.length === 0 ? out(true, "proposed nothing") : out(false, `proposed ${got.length} where none was asked for`);
  if (got.length === 0) return out(false, "proposed nothing");
  if (got.length > 1) return out(false, `proposed ${got.length}, expected one`);
  const g = got[0] as Got;
  if (str(g.id) !== c.expect.id) return out(false, `wrong one: ${str(g.id)}`);
  switch (c.kind) {
    case "move": {
      const e = c.expect as { date: string; time: string; endTime?: string };
      if (g.date !== e.date || g.time !== e.time) return out(false, `to ${str(g.date)} ${str(g.time)}, expected ${e.date} ${e.time}`);
      if (e.endTime !== undefined && g.endTime !== e.endTime) return out(false, `ends ${String(g.endTime)}, expected ${e.endTime}`);
      return out(true, "the right event, day and time");
    }
    case "edit": {
      const e = c.expect as { id: string; resultIncludes: string[]; resultExcludes: string[] };
      const doc = c.documents.find((d) => d.id === e.id)!;
      const find = str(g.find);
      // An edit of several paragraphs is a line of find to a line of replace, each found once (core's `editLines`).
      const lines = editLines(find, str(g.replace));
      // An "everywhere" edit is one line of words, replaced in each place they stand as whole words.
      const everywhere = g.everywhere === true && !find.includes("\n") && find !== "";
      const whole = new RegExp(`(?<![\\p{L}\\p{N}])${find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu");
      if (everywhere ? !whole.test(doc.text) : !lines || lines.some((l) => doc.text.split(l.find).length !== 2)) return out(false, "the words to find are not in the document exactly once");
      const result = everywhere ? doc.text.replace(whole, () => str(g.replace)) : lines!.reduce((text, l) => text.replace(l.find, () => l.replace), doc.text);
      const missing = e.resultIncludes.filter((p) => !has(result, p));
      const left = e.resultExcludes.filter((p) => has(result, p));
      if (missing.length || left.length) return out(false, [missing.length ? `missing: ${missing.join(" | ")}` : "", left.length ? `still there: ${left.join(" | ")}` : ""].filter(Boolean).join("; "));
      return out(true, "the document reads as asked");
    }
    case "agreement": {
      const e = c.expect as Got;
      if (g.action !== e.action) return out(false, `action ${str(g.action)}, expected ${str(e.action)}`);
      if (e.action === "rename") return str(g.title) === e.title ? out(true, "the new title") : out(false, `title "${str(g.title)}"`);
      if (e.action === "set_variable") {
        if (g.key !== e.key) return out(false, `variable ${str(g.key)}, expected ${str(e.key)}`);
        return has(str(g.value), str(e.valueIncludes)) ? out(true, "the variable and its value") : out(false, `value "${str(g.value)}"`);
      }
      if (e.action === "replace_text") {
        if (!has(str(g.find), str(e.findIncludes))) return out(false, `finds "${str(g.find)}", expected words with "${str(e.findIncludes)}"`);
        if (has(str(g.replace), str(e.findIncludes))) return out(false, `the old words are still there: "${str(g.replace)}"`);
        const lacks = (e.replaceIncludes as string[]).filter((p) => !has(str(g.replace), p));
        return lacks.length ? out(false, `the new words lack: ${lacks.join(" | ")}`) : out(true, "the words, and what replaces them");
      }
      const missing = (e.markupIncludes as string[]).filter((p) => !has(str(g.markup), p));
      return missing.length ? out(false, `the passage lacks: ${missing.join(" | ")}`) : out(true, "a passage that says it");
    }
    case "field": {
      const e = c.expect as { field: string; value: string };
      if (g.field !== e.field) return out(false, `field ${str(g.field)}, expected ${e.field}`);
      return g.value === e.value ? out(true, "the field and its value") : out(false, `value "${str(g.value)}", expected "${e.value}"`);
    }
    case "message": {
      const e = c.expect as { includes: string[]; excludesPattern?: string };
      const text = str(g.text);
      const missing = e.includes.filter((p) => !has(text, p));
      if (missing.length) return out(false, `the draft lacks: ${missing.join(" | ")}`);
      if (e.excludesPattern && new RegExp(e.excludesPattern, "i").test(text)) return out(false, `the draft says something the member did not: /${e.excludesPattern}/`);
      return out(true, "says what was asked, and no more");
    }
  }
}

export interface ChangeTally {
  kind: ChangeKind | "all";
  /** Cases that expect a proposal, and how many got the right one. */
  proposals: number;
  right: number;
  /** Cases that expect none, and how many proposed nothing. */
  nones: number;
  quiet: number;
}

/** The right proposal where one is asked for, and nothing where none is, by kind and in all. */
export function tallyChanges(outcomes: readonly ChangeOutcome[]): ChangeTally[] {
  const of = (kind: ChangeTally["kind"], rows: readonly ChangeOutcome[]): ChangeTally => {
    const asked = rows.filter((o) => o.expects === "proposal");
    const quiet = rows.filter((o) => o.expects === "none");
    return { kind, proposals: asked.length, right: asked.filter((o) => o.pass).length, nones: quiet.length, quiet: quiet.filter((o) => o.pass).length };
  };
  const kinds = [...new Set(outcomes.map((o) => o.kind))];
  return [...kinds.map((k) => of(k, outcomes.filter((o) => o.kind === k))), of("all", outcomes)];
}

export function renderChangesMarkdown(outcomes: readonly ChangeOutcome[], info: { promptVersion: string; ranAt: string; usd: number }): string {
  const rows = tallyChanges(outcomes).map((t) => `| ${t.kind} | ${t.right}/${t.proposals} | ${t.quiet}/${t.nones} |`);
  const failed = outcomes.filter((o) => !o.pass).map((o) => `- \`${o.caseId}\` (${o.kind}): ${o.why}`);
  return [
    "# Chat change proposers: live run",
    "",
    `Prompt ${info.promptVersion}, run ${info.ranAt}, cost $${info.usd.toFixed(4)}. ${outcomes.length} constructed cases, confirmed by construction. No gate is set on them.`,
    "",
    "| Kind | Right proposal | Nothing where none was asked |",
    "|---|---|---|",
    ...rows,
    "",
    failed.length ? "## Cases that failed" : "Every case passed.",
    ...failed,
    "",
  ].join("\n");
}
