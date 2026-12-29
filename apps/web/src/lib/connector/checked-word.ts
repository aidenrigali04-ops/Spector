import "server-only";
import { DEFAULT_PAGE_SETUP, doc, downloadName, heading, numbered, para, type DocJSON } from "@spector/core/docs";
import type { ConnectorLink } from "@spector/db";
import { getRun, start } from "workflow/api";
import { workflowRunData } from "@/lib/check-retention";
import { exportModel } from "@/server/docs/word/model";
import { writeDocx } from "@/server/docs/word/write-docx";
import { checkedWordWorkflow, type CheckedWordChange, type CheckedWordInput, type CheckedWordOutput } from "@/workflows/checked-word";
import { DRAFT_NOT_FOUND_COPY } from "./draft";
import { draftWordLink, draftWordUrl, type WordAnswer } from "./draft-word";
import { ENDED, LINK_CAP_COPY, memberOfLink, POLL_MS, readConnectorCheck, RUN_ID, TOO_LONG_COPY, versionOf, type RunsDeps } from "./runs";

/**
 * `export_word` for a checked document: the text a check covered, as a Word file with the check's corrections
 * as tracked changes the lawyer accepts or rejects in Word. The only corrections are the check's own fixes
 * (a misquote, with the source's words); nothing else in the text is touched. Citations that are not Verified
 * are listed on a last page.
 *
 * The assistant sends the text again with the check's id, and it must be the very text the check covered (the
 * same version), so a correction is never laid over words the check did not read. The text waits in a run of its
 * own, recorded for the link like a check, and is purged with it.
 */
export const WORD_UNAVAILABLE_COPY = "Spector couldn't make this Word file right now. Please try again.";
export const NO_TEXT_COPY = "This id is not a Spector draft. To get a checked document as a Word file, send the check's id together with the full text that check covered.";
export const CHECK_RUNNING_COPY = "This check is still running. Collect it with get_check first, then ask for the Word file.";
export const CHECK_UNFINISHED_COPY = "This check did not finish, so there is no checked document to export. Check the text again with check_document.";
export const wrongVersionCopy = (version: string | undefined) =>
  `This is not the text that check covered${version ? ` (version ${version})` : ""}. Check this text with check_document, then export it with the new check's id.`;
export const CHECK_NOTES_HEADING = "Spector's check (delete this page before the document is used)";
const TITLE_MAX = 120;
const DEFAULT_TITLE = "Checked draft";

export type CheckedWordAnswer = WordAnswer | { kind: "checked-word"; id: string; url: string; title: string; version: string; changes: number; unplaced: number; flagged: number };

export interface CheckedWordDeps {
  runs: Pick<RunsDeps, "settings" | "counter" | "store" | "cancel" | "runs" | "now" | "sleep" | "reportUrl" | "maxBytes" | "isCheck">;
  /** Whether the run is a Word export's. */
  isExport(runId: string): Promise<boolean>;
  start(input: CheckedWordInput): Promise<string>;
  /** Removes a run's data: the text it holds. */
  remove(runId: string): Promise<void>;
  output(runId: string): Promise<CheckedWordOutput | null>;
}

export function checkedWordDepsFromEnv(runs: RunsDeps): CheckedWordDeps {
  return {
    runs,
    isExport: async (runId) => (await getRun(runId).workflowName).endsWith("checkedWordWorkflow"),
    start: async (input) => (await start(checkedWordWorkflow, [input])).runId,
    remove: async (runId) => void (await workflowRunData.removeData(runId)),
    output: async (runId) => {
      const value = (await getRun(runId).returnValue) as Partial<CheckedWordOutput> | null | undefined;
      return value && value.kind === "checked-word" && typeof value.text === "string" ? (value as CheckedWordOutput) : null;
    },
  };
}

/* ---- where each correction goes ---- */

export type Segment = { text: string; change?: "insertion" | "deletion" };
const paragraphsOf = (text: string) => text.split(/\r?\n[ \t]*(?:\r?\n[ \t]*)+/).map((p) => p.trim()).filter(Boolean);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The quote as the text may hold it: any run of white space (a line's end, two spaces) for each of its own. */
const finder = (quote: string) => new RegExp(quote.trim().split(/\s+/).map(escaped).join("\\s+"), "g");
const words = (s: string) => s.split(/(\s+)/).filter((w) => w !== "");

/** Past this many words a side, the comparison keeps to the ends: a quote is never this long. */
const DIFF_WORDS = 1500;

/**
 * The text's words against the source's, as what stays, what goes and what comes in. Only the words that differ
 * are struck and put in: the words a misquote shares with its source stay as they are. What stays and what goes,
 * read together, is the text exactly as it was.
 */
export function difference(old: string, next: string): Segment[] {
  const a = words(old);
  const b = words(next);
  const space = (x: string) => !x.trim();
  // White space is white space: a line's end in the text where the source has a space is no difference.
  const same = (x: string, y: string) => x === y || (space(x) && space(y));
  type Op = { kind: "keep" | "gone" | "put"; text: string };
  const ops: Op[] = [];
  let head = 0;
  while (head < a.length && head < b.length && same(a[head]!, b[head]!)) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && same(a[a.length - 1 - tail]!, b[b.length - 1 - tail]!)) tail++;
  for (const w of a.slice(0, head)) ops.push({ kind: "keep", text: w });
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  if (x.length > DIFF_WORDS || y.length > DIFF_WORDS) {
    for (const w of x) ops.push({ kind: "gone", text: w });
    for (const w of y) ops.push({ kind: "put", text: w });
  } else {
    // The longest run of words the two share, in order; the rest is what changed.
    const lcs = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let m = x.length - 1; m >= 0; m--) for (let n = y.length - 1; n >= 0; n--) lcs[m]![n] = same(x[m]!, y[n]!) ? lcs[m + 1]![n + 1]! + 1 : Math.max(lcs[m + 1]![n]!, lcs[m]![n + 1]!);
    let m = 0;
    let n = 0;
    while (m < x.length || n < y.length) {
      if (m < x.length && n < y.length && same(x[m]!, y[n]!)) {
        ops.push({ kind: "keep", text: x[m]! });
        m++;
        n++;
      } else if (m < x.length && (n >= y.length || lcs[m + 1]![n]! >= lcs[m]![n + 1]!)) ops.push({ kind: "gone", text: x[m++]! });
      else ops.push({ kind: "put", text: y[n++]! });
    }
  }
  for (const w of a.slice(a.length - tail)) ops.push({ kind: "keep", text: w });
  // A space kept between two changed words is part of one change, so "a b" becomes "x y" in one stroke. A line's
  // end is left alone: a tracked change keeps to one line.
  for (let k = 1; k < ops.length - 1; k++) {
    const o = ops[k]!;
    if (o.kind === "keep" && space(o.text) && !/[\r\n]/.test(o.text) && ops[k - 1]!.kind !== "keep" && ops[k + 1]!.kind !== "keep") {
      ops.splice(k, 1, { kind: "gone", text: o.text }, { kind: "put", text: " " });
      k++;
    }
  }
  // Each run of changes: what goes, then what comes in.
  const out: Segment[] = [];
  for (let k = 0; k < ops.length; ) {
    if (ops[k]!.kind === "keep") {
      const last = out[out.length - 1];
      if (last && !last.change) last.text += ops[k]!.text;
      else out.push({ text: ops[k]!.text });
      k++;
      continue;
    }
    let gone = "";
    let put = "";
    for (; k < ops.length && ops[k]!.kind !== "keep"; k++) {
      if (ops[k]!.kind === "gone") gone += ops[k]!.text;
      else put += ops[k]!.text;
    }
    if (gone) out.push({ text: gone, change: "deletion" });
    if (put) out.push({ text: put, change: "insertion" });
  }
  return out;
}

export interface Placed {
  /** The text's paragraphs, each as what stays, what goes and what comes in. */
  paragraphs: Segment[][];
  placed: number;
  /**
   * Corrections left for the lawyer's hand: the quote is not in the text exactly once, runs into another
   * correction, or its change crosses a line's end (a tracked change keeps to one line, so accepting or rejecting
   * it leaves the lines as they were).
   */
  unplaced: CheckedWordChange[];
}

/** Lays each correction over the one place its quote stands. A quote found nowhere, or twice, is never guessed at. */
export function placeChanges(text: string, changes: readonly CheckedWordChange[]): Placed {
  const paragraphs = paragraphsOf(text);
  const spots: { p: number; at: number; end: number; put: Segment[] }[] = [];
  const unplaced: CheckedWordChange[] = [];
  for (const change of changes) {
    const quote = change.replace.trim();
    const hits = quote ? paragraphs.flatMap((body, p) => [...body.matchAll(finder(quote))].map((m) => ({ p, at: m.index, end: m.index + m[0].length, found: m[0] }))) : [];
    const hit = hits.length === 1 ? hits[0]! : null;
    if (!hit) {
      unplaced.push(change);
      continue;
    }
    // The source's words on one line: its own line ends are not the text's.
    const put = difference(hit.found, change.replaceWith.trim().replace(/\s+/g, " "));
    const changed = put.filter((x) => x.change);
    // Already as the source has it (white space aside): nothing to change, and nothing for the lawyer to do.
    if (!changed.some((x) => x.text.trim())) continue;
    // The same correction from a second finding is already made.
    if (spots.some((s) => s.p === hit.p && s.at === hit.at && s.end === hit.end && JSON.stringify(s.put) === JSON.stringify(put))) continue;
    if (changed.some((x) => /[\r\n]/.test(x.text)) || spots.some((s) => s.p === hit.p && s.at < hit.end && hit.at < s.end)) {
      unplaced.push(change);
      continue;
    }
    spots.push({ p: hit.p, at: hit.at, end: hit.end, put });
  }
  return {
    paragraphs: paragraphs.map((body, p) => {
      const out: Segment[] = [];
      let at = 0;
      for (const s of spots.filter((x) => x.p === p).sort((x, y) => x.at - y.at)) {
        if (s.at > at) out.push({ text: body.slice(at, s.at) });
        out.push(...s.put);
        at = s.end;
      }
      if (at < body.length) out.push({ text: body.slice(at) });
      return out;
    }),
    placed: spots.length,
    unplaced,
  };
}

/* ---- the file ---- */

function paragraphOf(segments: readonly Segment[], at: string): DocJSON {
  const nodes: DocJSON[] = [];
  for (const s of segments) {
    const marks = s.change ? [{ type: s.change, attrs: { author: "Spector", date: at } }] : undefined;
    s.text.split(/\r?\n/).forEach((line, i) => {
      if (i > 0) nodes.push({ type: "hardBreak" });
      if (line) nodes.push({ type: "text", text: line, ...(marks ? { marks } : {}) });
    });
  }
  return para(...nodes);
}

const quoted = (s: string) => `"${s.trim().replace(/\s+/g, " ")}"`;

/** The checked text with its corrections as tracked changes, then what the check found on a page of its own. */
export function checkedDocument(o: CheckedWordOutput): DocJSON {
  const laid = placeChanges(o.text, o.changes);
  return doc(
    ...laid.paragraphs.map((p) => paragraphOf(p, o.at)),
    { type: "pageBreak" },
    heading(2, CHECK_NOTES_HEADING),
    para(o.summary),
    para(`This covers version ${o.version} of the text, and only that version. ${laid.placed === 0 ? "The check had no correction to make in the text." : `${laid.placed} ${laid.placed === 1 ? "quote is" : "quotes are"} corrected to the source's own words as tracked changes: accept or reject each one in Word's Review tab.`}`),
    ...(laid.unplaced.length ? [heading(3, "Corrections Spector could not place in the text (make these by hand)"), numbered(laid.unplaced.map((c) => `${c.citation}: ${quoted(c.replace)} should read ${quoted(c.replaceWith)}`))] : []),
    ...(o.flagged.length ? [heading(3, "Citations that are not Verified"), numbered(o.flagged.map((f) => `${f.citation}: ${f.status}.${f.reason ? ` ${f.reason}` : ""}`))] : []),
    para(o.notice),
  );
}

export async function checkedWordFile(o: CheckedWordOutput): Promise<{ bytes: Uint8Array; fileName: string }> {
  const model = exportModel({ title: o.title, content: checkedDocument(o), pageSetup: DEFAULT_PAGE_SETUP });
  return { bytes: await writeDocx(model, () => undefined), fileName: downloadName(o.title, "docx") };
}

/* ---- the tool ---- */

const message = (text: string): CheckedWordAnswer => ({ kind: "message", text });

/**
 * `export_word`. With no text the id is a draft's (draft-word.ts). With text it is a finished check's, and the
 * text must be the version that check covered.
 */
export async function exportWord(
  deps: CheckedWordDeps & { drafts: Parameters<typeof draftWordLink>[0] },
  link: ConnectorLink,
  asked: { id: string; text: string | undefined; title: string | undefined },
  origin: string,
): Promise<CheckedWordAnswer> {
  const text = typeof asked.text === "string" ? asked.text.trim() : "";
  if (!text) {
    const answer = await draftWordLink(deps.drafts, link, asked.id, origin);
    return answer.kind === "message" && answer.text === DRAFT_NOT_FOUND_COPY ? message(NO_TEXT_COPY) : answer;
  }
  if (new TextEncoder().encode(text).byteLength > deps.runs.maxBytes) return message(TOO_LONG_COPY);

  const check = await readConnectorCheck(deps.runs, link, asked.id);
  if (check.kind === "message") return check;
  const f = check.findings;
  if (f.state === "running") return message(CHECK_RUNNING_COPY);
  if (f.state !== "finished") return message(CHECK_UNFINISHED_COPY);
  const version = versionOf(text);
  if (check.version !== version) return message(wrongVersionCopy(check.version));

  const title = (typeof asked.title === "string" ? asked.title : "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) || DEFAULT_TITLE;
  const input: CheckedWordInput = {
    title,
    text,
    version,
    checkId: asked.id,
    summary: f.summary,
    notice: f.notice,
    changes: f.findings.flatMap((x) => (x.fix ? [{ citation: x.citation, replace: x.fix.replace, replaceWith: x.fix.replaceWith }] : [])),
    flagged: f.findings.filter((x) => x.status !== "Verified").map((x) => ({ citation: x.citation, status: x.status, reason: x.reason })),
    at: deps.runs.now().toISOString(),
  };
  const laid = placeChanges(text, input.changes);

  let runId: string;
  try {
    // It holds a document for the retention window, so it is one of the link's runs for the day. No model is called.
    const member = memberOfLink(link);
    const counted = member ? deps.runs.counter(`member:${member.userId}`, deps.runs.settings.memberDailyRuns) : deps.runs.counter(link.id, deps.runs.settings.demoDailyRuns);
    if (!(await counted.tryStart())) return message(LINK_CAP_COPY);
    runId = await deps.start(input);
  } catch {
    // Never the error's own text: it could carry the document.
    return message(WORD_UNAVAILABLE_COPY);
  }
  try {
    await deps.runs.store.addRun(link.id, runId, deps.runs.now());
  } catch {
    // A run its link could never read, or the purge reach: stopped if it is still going, and its text removed.
    await deps.runs.cancel(runId).catch(() => undefined);
    await deps.remove(runId).catch(() => console.error(`Spector could not remove unrecorded Word export ${runId}.`));
    return message(WORD_UNAVAILABLE_COPY);
  }
  let ready = false;
  try {
    // The link is given once the file can be made: the run has nothing to do but end.
    const until = deps.runs.now().getTime() + deps.runs.settings.waitSeconds * 1000;
    for (;;) {
      const status = await deps.runs.runs.status(runId);
      ready = status === "completed";
      if (ready) break;
      if (status === null || ENDED.has(status)) return message(WORD_UNAVAILABLE_COPY);
      const left = until - deps.runs.now().getTime();
      if (left <= 0) break;
      await deps.runs.sleep(Math.min(POLL_MS, left));
    }
  } catch {
    return message(WORD_UNAVAILABLE_COPY);
  }
  // A link is given only to a file that can be made now.
  if (!ready) return message(WORD_UNAVAILABLE_COPY);
  return { kind: "checked-word", id: runId, url: draftWordUrl(origin, runId), title, version, changes: laid.placed, unplaced: laid.unplaced.length, flagged: input.flagged.length };
}

export function checkedWordText(a: Extract<CheckedWordAnswer, { kind: "checked-word" }>): string {
  return [
    `The Word file of "${a.title}" is ready: ${a.url}`,
    "Give the lawyer this link as it is. It opens in the browser where they are signed in to Spector, or, for a free link, the browser where they made the link.",
    a.changes === 0 ? `The file is the text that check covered (version ${a.version}). The check had no correction to lay over it.` : `The file is the text that check covered (version ${a.version}), with ${a.changes} ${a.changes === 1 ? "quote" : "quotes"} corrected to the source's own words as tracked changes for the lawyer to accept or reject in Word.`,
    ...(a.unplaced ? [`${a.unplaced} ${a.unplaced === 1 ? "correction" : "corrections"} could not be placed in the text and ${a.unplaced === 1 ? "is" : "are"} listed on the file's last page to make by hand.`] : []),
    ...(a.flagged ? [`${a.flagged} ${a.flagged === 1 ? "citation that is" : "citations that are"} not Verified ${a.flagged === 1 ? "is" : "are"} listed there too. Spector changed nothing else in the text.`] : ["Spector changed nothing else in the text."]),
  ].join("\n");
}

/** The checked document `runId`, for a browser: one of `linkIds` must have asked for it. Anything else is null. */
export async function checkedWordForBrowser(deps: Pick<CheckedWordDeps, "runs" | "isExport" | "output">, linkIds: readonly string[], runId: string): Promise<CheckedWordOutput | null> {
  if (!RUN_ID.test(runId)) return null;
  for (const id of new Set(linkIds)) {
    if (!(await deps.runs.store.ownsRun(id, runId))) continue;
    const status = await deps.runs.runs.status(runId);
    if (status !== "completed" || !(await deps.isExport(runId))) return null;
    return await deps.output(runId);
  }
  return null;
}
