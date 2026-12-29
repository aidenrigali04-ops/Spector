import "server-only";
import { getRun, start } from "workflow/api";
import { fitSources, MATTER_DRAFT_INSTRUCTION_CHARS, MATTER_DRAFT_KIND_CHARS, type MatterDraftResult } from "@spector/brain";
import type { ConnectorLink } from "@spector/db";
import { checkSettings } from "@/lib/check-start";
import { checksEnabled, DAILY_CAP_COPY } from "@/lib/checks-server";
import { appRunCounter } from "@/lib/shared-stores";
import { draftDocumentWorkflow, type DraftDocumentInput, type DraftDocumentOutput } from "@/workflows/draft-document";
import { factSources } from "./document-check";
import { liveModelAvailable } from "./live-model";
import { matterContext, type MatterAnswer, type MatterContextDeps } from "./matter-context";
import { DEMO_CAP_COPY, ENDED, LINK_CAP_COPY, memberOfLink, POLL_MS, RUN_ID, versionOf, type RunsDeps } from "./runs";

type Env = Record<string, string | undefined>;

/**
 * `draft_document` and `get_draft`: a first draft of a document, written from a matter's own file. The draft is a
 * job: it starts, the call waits a short while, and a draft still being written is collected later with its id. It
 * counts against the same daily caps as a check, and is recorded in `connector_runs` so only its link reads it.
 *
 * The draft is never saved to the firm's documents here, and nothing in it has been verified.
 */
export const DRAFT_UNAVAILABLE_COPY = "Spector can't write a draft right now. Please try again.";
export const DRAFT_FAILED_COPY = "Spector couldn't finish this draft. Start it again with draft_document.";
export const DRAFT_NOT_FOUND_COPY = "This draft wasn't found.";
export const NO_KIND_COPY = "Say what kind of document to draft, for example a demand letter or a status update to the client.";
export const NO_MATTER_FILE_COPY = "This matter has nothing on file to draft from yet. Add its facts and documents in Spector first.";

/** Without the client's name, as for a text sent to be checked. */
export const DECLINED_DRAFT_COPY = "What you asked for names a client who declined AI use, so Spector didn't write it. Their choice is under AI use on their page in Spector.";

export type DraftAnswer =
  | { kind: "message"; text: string }
  /** The matter named was not one matter: which to pick from. Nothing was started. */
  | { kind: "choose"; pick: Extract<MatterAnswer, { kind: "choose" }> }
  | { kind: "draft"; id: string; state: "running" }
  | { kind: "draft"; id: string; state: "done"; matter: string; sample: boolean; version: string; draft: Extract<MatterDraftResult, { status: "drafted" }> };

const message = (text: string): DraftAnswer => ({ kind: "message", text });
/** `factSources`' labels for what every matter has, whatever is on file. */
const HEADER_LABELS = new Set(["Matter details", "Matter summary", "Parties"]);

export interface DraftDeps {
  runs: Pick<RunsDeps, "settings" | "declined" | "counter" | "demoCounter" | "store" | "cancel" | "runs" | "now" | "sleep">;
  matters: MatterContextDeps;
  /** Whether a draft can be written here at all: checks are on and configured, and a live model call can run. */
  available(): Promise<boolean>;
  /** Counts the draft against the site's own daily runs, as a check is. False at the cap. */
  countSite(): Promise<boolean>;
  /** Whether the run is a draft's, and not a check this link started. */
  isDraft(runId: string): Promise<boolean>;
  /** Starts the draft's run and answers its id. */
  start(input: DraftDocumentInput): Promise<string>;
  /** A completed run's answer; null when it is not a draft's. */
  output(runId: string): Promise<DraftDocumentOutput | null>;
}

export function draftDepsFromEnv(env: Env, runs: RunsDeps, matters: MatterContextDeps): DraftDeps {
  return {
    runs,
    matters,
    available: async () => checksEnabled(env) && checkSettings(env).ok && (await liveModelAvailable(env)),
    countSite: async () => {
      const ready = checkSettings(env);
      return ready.ok && (await appRunCounter(ready.settings.SPECTOR_DAILY_RUN_CAP).tryStart());
    },
    isDraft: async (runId) => (await getRun(runId).workflowName).endsWith("draftDocumentWorkflow"),
    start: async (input) => (await start(draftDocumentWorkflow, [input])).runId,
    output: async (runId) => {
      const value = (await getRun(runId).returnValue) as Partial<DraftDocumentOutput> | null | undefined;
      return value && value.kind === "draft" && value.result ? (value as DraftDocumentOutput) : null;
    },
  };
}

async function read(deps: Pick<DraftDeps, "runs" | "output" | "isDraft">, runId: string): Promise<DraftAnswer> {
  const status = await deps.runs.runs.status(runId);
  // A check's id is not a draft, running or ended.
  if (status === null || !(await deps.isDraft(runId))) return message(DRAFT_NOT_FOUND_COPY);
  if (!ENDED.has(status)) return { kind: "draft", id: runId, state: "running" };
  if (status !== "completed") return message(DRAFT_FAILED_COPY);
  const out = await deps.output(runId);
  // A check's id, or any other run of this link, is not a draft.
  if (!out) return message(DRAFT_NOT_FOUND_COPY);
  if (out.result.status !== "drafted") return message(DRAFT_FAILED_COPY);
  return { kind: "draft", id: runId, state: "done", matter: out.matter, sample: out.sample, version: versionOf(out.result.text), draft: out.result };
}

/**
 * Starts a draft of `kind` for the matter `link` names and waits, at most the configured seconds, for it. A matter
 * that is not one matter answers the list to pick from and starts nothing.
 */
export async function startDraft(deps: DraftDeps, link: ConnectorLink, asked: { matter: string | undefined; kind: string; instructions: string | undefined }): Promise<DraftAnswer> {
  const kind = (typeof asked.kind === "string" ? asked.kind : "").replace(/\s+/g, " ").trim().slice(0, MATTER_DRAFT_KIND_CHARS);
  if (!kind) return message(NO_KIND_COPY);
  const instructions = (typeof asked.instructions === "string" ? asked.instructions : "").trim().slice(0, MATTER_DRAFT_INSTRUCTION_CHARS);
  const about = `${kind}. ${instructions}`;
  const member = memberOfLink(link);
  try {
    if (!(await deps.available())) return message(DRAFT_UNAVAILABLE_COPY);
    // The member's own words reach the model too: they can name a client other than the matter's.
    if (member && (await deps.runs.declined(member, about))) return message(DECLINED_DRAFT_COPY);
  } catch {
    return message(DRAFT_UNAVAILABLE_COPY);
  }

  // The record is searched with what the document is for, so its passages bear on it.
  const opened = await matterContext(deps.matters, link, asked.matter, about, MATTER_DRAFT_INSTRUCTION_CHARS + MATTER_DRAFT_KIND_CHARS + 2);
  if (opened.kind === "message") return message(opened.text);
  if (opened.kind === "choose") return { kind: "choose", pick: opened };
  // Only what one draft reads leaves the firm's database for the run's input.
  const { kept: sources } = fitSources(factSources(opened.context));
  // The matter's name, summary and parties alone are not a file to draft from.
  if (!sources.some((s) => !HEADER_LABELS.has(s.label))) return message(NO_MATTER_FILE_COPY);

  let runId: string;
  try {
    const counted = member ? deps.runs.counter(`member:${member.userId}`, deps.runs.settings.memberDailyRuns) : deps.runs.counter(link.id, deps.runs.settings.demoDailyRuns);
    if (!(await counted.tryStart())) return message(LINK_CAP_COPY);
    if (link.kind === "demo" && !(await deps.runs.demoCounter(deps.runs.settings.demoTotalDailyRuns).tryStart())) return message(DEMO_CAP_COPY);
    if (!(await deps.countSite())) return message(DAILY_CAP_COPY);
    runId = await deps.start({ kind, instructions, matterId: opened.context.matter.id, matterName: opened.context.matter.name, sample: opened.context.sample, sources, member });
  } catch {
    // Never the error's own text: it could carry the matter's file.
    return message(DRAFT_UNAVAILABLE_COPY);
  }

  try {
    await deps.runs.store.addRun(link.id, runId, deps.runs.now());
  } catch {
    // A run its link could never read is cancelled.
    await deps.runs.cancel(runId).catch(() => console.error(`Spector could not cancel unrecorded connector draft ${runId}.`));
    return message(DRAFT_UNAVAILABLE_COPY);
  }

  let ended = false;
  try {
    const until = deps.runs.now().getTime() + deps.runs.settings.waitSeconds * 1000;
    for (;;) {
      const status = await deps.runs.runs.status(runId);
      ended = status === null || ENDED.has(status);
      if (ended) break;
      const left = until - deps.runs.now().getTime();
      if (left <= 0) break;
      await deps.runs.sleep(Math.min(POLL_MS, left));
    }
    return await read(deps, runId);
  } catch {
    // A draft still being written is collected with its id; one that ended and could not be read is not.
    return ended ? message(DRAFT_UNAVAILABLE_COPY) : { kind: "draft", id: runId, state: "running" };
  }
}

/** A draft this link started. Another link's run, a check's id, or an unknown id reads as not found. */
export async function readDraft(deps: Pick<DraftDeps, "runs" | "output" | "isDraft">, link: Pick<ConnectorLink, "id">, runId: string): Promise<DraftAnswer> {
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return message(DRAFT_NOT_FOUND_COPY);
  try {
    if (!(await deps.runs.store.ownsRun(link.id, runId))) return message(DRAFT_NOT_FOUND_COPY);
    return await read(deps, runId);
  } catch {
    return message(DRAFT_UNAVAILABLE_COPY);
  }
}

export const DRAFT_NOT_VERIFIED = "This is a first draft written only from the matter's file. Nothing in it has been verified: read it against the sources named, and run the final text through check_document before it is used.";

/** The draft in words, for an assistant that reads text and not the structured result. */
export function draftText(a: Extract<DraftAnswer, { kind: "draft" }>): string {
  if (a.state === "running") return `Spector is still writing this draft. Call get_draft with id "${a.id}" to collect it.`;
  const d = a.draft;
  const lines = [`Spector draft: ${d.title}`, `Matter: ${a.matter}${a.sample ? " (Spector's sample matter; it is made up)" : ""}`, "", d.text, ""];
  const sourced = d.paragraphs.map((p, i) => ({ n: i + 1, sources: p.sources })).filter((p) => p.sources.length);
  if (sourced.length) lines.push("Where each paragraph's facts come from:", ...sourced.map((p) => `Paragraph ${p.n}: ${[...new Set(p.sources.map((s) => s.label))].join("; ")}`), "");
  if (d.gaps.length) lines.push(`Left open for the lawyer (${d.blanks} ${d.blanks === 1 ? "blank" : "blanks"} marked in the text):`, ...d.gaps.map((g, i) => `${i + 1}. ${g}`), "");
  if (d.partial) lines.push("The matter's file was too long to read whole, so part of it was not used.");
  lines.push(DRAFT_NOT_VERIFIED, `This is version ${a.version} of the draft. Show the lawyer the open items; do not fill a blank yourself.`);
  return lines.join("\n");
}
