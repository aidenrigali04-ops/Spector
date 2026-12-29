import "server-only";
import { bold, DEFAULT_PAGE_SETUP, doc, downloadName, heading, numbered, para, type DocJSON } from "@spector/core/docs";
import type { ConnectorLink } from "@spector/db";
import { exportModel } from "@/server/docs/word/model";
import { writeDocx } from "@/server/docs/word/write-docx";
import { DRAFT_NOT_VERIFIED, DRAFT_UNAVAILABLE_COPY, readDraft, type DraftAnswer, type DraftDeps } from "./draft";
import { RUN_ID } from "./runs";

/**
 * `export_word`: a draft Spector wrote, as a Word file. The tool answers a link and never the file: a connector
 * cannot hand an assistant a file. The link carries no secret. It works in the browser that holds the link's
 * cookie (a free link) or is signed in as the member whose link started the draft, so the address alone, pasted
 * anywhere else, reads as not found.
 *
 * The file is the draft as Spector wrote it, its blanks highlighted, with Spector's notes on a last page.
 */
export const DRAFT_STILL_WRITING_COPY = "Spector is still writing this draft. Collect it with get_draft first, then ask for the Word file.";
export const NOTES_HEADING = "Spector's notes (delete this page before the document is used)";

type Done = Extract<DraftAnswer, { kind: "draft"; state: "done" }>;
export type WordAnswer = { kind: "message"; text: string } | { kind: "word"; id: string; url: string; title: string; version: string };

/** The address of a draft's Word file. */
export const draftWordUrl = (origin: string, runId: string): string => `${origin.replace(/\/+$/, "")}/api/connector/drafts/${encodeURIComponent(runId)}/word`;

/** The link to the Word file of a finished draft this link started. */
export async function draftWordLink(deps: Pick<DraftDeps, "runs" | "output" | "isDraft">, link: ConnectorLink, runId: string, origin: string): Promise<WordAnswer> {
  const answer = await readDraft(deps, link, runId);
  if (answer.kind === "message") return answer;
  if (answer.kind !== "draft" || answer.state !== "done") return { kind: "message", text: DRAFT_STILL_WRITING_COPY };
  return { kind: "word", id: runId, url: draftWordUrl(origin, runId), title: answer.draft.title, version: answer.version };
}

export function wordText(a: Extract<WordAnswer, { kind: "word" }>): string {
  return [
    `The Word file of "${a.title}" is ready: ${a.url}`,
    "Give the lawyer this link as it is. It opens in the browser where they are signed in to Spector, or, for a free link, the browser where they made the link.",
    `The file is the draft as Spector wrote it (version ${a.version}), with its blanks highlighted and Spector's notes on a last page. It does not hold any change made in this conversation since.`,
  ].join("\n");
}

/** A blank, to its closing bracket: one holding a bracketed word of its own, or never closed, is marked to its end. */
const BLANK = /\[(?:AUTHORITY )?NEEDED:(?:[^\[\]]|\[[^\]]*\])*(?:\]|$)/g;
const marked = (text: string): DocJSON => ({ type: "text", text, marks: [{ type: "highlight" }] });

/** One line's text, its blanks highlighted so none is missed on the page. */
function lineRuns(line: string): (string | DocJSON)[] {
  const out: (string | DocJSON)[] = [];
  let at = 0;
  for (const m of line.matchAll(BLANK)) {
    out.push(line.slice(at, m.index), marked(m[0]));
    at = m.index + m[0].length;
  }
  out.push(line.slice(at));
  return out;
}

const linesOf = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

function paragraphOf(text: string): DocJSON {
  const lines = linesOf(text);
  return para(...lines.flatMap((line, i) => [...(i ? [{ type: "hardBreak" } as DocJSON] : []), ...lineRuns(line)]));
}

/** The draft as a document: its paragraphs, then Spector's notes on a page of their own. */
export function draftDocument(a: Done): DocJSON {
  const d = a.draft;
  // The blanks the page shows highlighted, counted as they are marked.
  const blanks = d.paragraphs.reduce((n, p) => n + linesOf(p.text).reduce((m, line) => m + [...line.matchAll(BLANK)].length, 0), 0);
  const sourced = d.paragraphs.map((p, i) => ({ n: i + 1, labels: [...new Set(p.sources.map((s) => s.label))] })).filter((p) => p.labels.length);
  return doc(
    ...d.paragraphs.map((p) => paragraphOf(p.text)),
    { type: "pageBreak" },
    heading(2, NOTES_HEADING),
    para(DRAFT_NOT_VERIFIED),
    para(`Matter: ${a.matter}${a.sample ? " (Spector's sample matter; it is made up)" : ""}. Version ${a.version} of the draft.`),
    ...(d.gaps.length ? [heading(3, `Left open for the lawyer (${blanks} ${blanks === 1 ? "blank" : "blanks"} highlighted in the text)`), numbered(d.gaps)] : []),
    ...(sourced.length ? [heading(3, "Where each paragraph's facts come from"), ...sourced.map((p) => para(bold(`Paragraph ${p.n}: `), p.labels.join("; ")))] : []),
    ...(d.partial ? [para("The matter's file was too long to read whole, so part of it was not used.")] : []),
  );
}

export async function draftWordFile(a: Done): Promise<{ bytes: Uint8Array; fileName: string }> {
  const model = exportModel({ title: a.draft.title, content: draftDocument(a), pageSetup: DEFAULT_PAGE_SETUP });
  return { bytes: await writeDocx(model, () => undefined), fileName: downloadName(a.draft.title, "docx") };
}

/**
 * The finished draft `runId`, for a browser: one of `linkIds` (the link its cookie names, and the links of the
 * member signed in) must have started it. Anything else is null, which the route answers as not found.
 */
export async function draftForBrowser(deps: Pick<DraftDeps, "runs" | "output" | "isDraft">, linkIds: readonly string[], runId: string): Promise<Done | null> {
  if (!RUN_ID.test(runId)) return null;
  for (const id of new Set(linkIds)) {
    // Asked here, uncaught: a store that can't be reached is a failure to try again, not a draft that isn't there.
    if (!(await deps.runs.store.ownsRun(id, runId))) continue;
    const answer = await readDraft(deps, { id }, runId);
    if (answer.kind === "message" && answer.text === DRAFT_UNAVAILABLE_COPY) throw new Error("A draft could not be read");
    return answer.kind === "draft" && answer.state === "done" ? answer : null;
  }
  return null;
}
