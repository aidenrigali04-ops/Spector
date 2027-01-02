import { typedMark } from "@spector/core";
import type { ConnectorLink } from "@spector/db";

/**
 * `get_matter_context`: opens one matter by name or number and answers what a task needs from it, each line
 * with where it came from. A member's link reads their firm's matters as that member (row-level security and the
 * matter walls decide what is there); a demo link reads the sample matter and nothing else.
 *
 * What is returned enters the assistant's conversation, so it is the least that serves: titles, dates, short
 * passages and the fact sheet, never a whole document. No model is called here, but an assistant is one: a matter
 * whose client declined AI use isn't opened, and isn't offered by name either.
 */
export interface MatterChoice {
  id: string;
  name: string;
  number: string | null;
  clientName: string;
  status: string;
}

export interface MatterContext {
  /** The sample matter: its people and facts are made up. */
  sample: boolean;
  matter: MatterChoice & { practiceArea: string | null; jurisdiction: string | null; summary: string | null };
  parties: { name: string; role: string }[];
  /** The matter's fact sheet: facts a lawyer approved, with the words they came from. */
  facts: { label: string; value: string; source: string | null }[];
  documents: { title: string; detail: string }[];
  agreements: { title: string; detail: string; terms: string[] }[];
  /** Deadlines, hearings and meetings in the days ahead, soonest first. */
  dates: { on: string; title: string; kind: string; note: string | null }[];
  /** Notes, calls and meetings, newest first. */
  notes: { on: string; title: string; text: string }[];
  /** Pages of the matter's record that match the question, when one was asked. `typed`: a person typed in the page's text, because nobody could read it. */
  passages: { file: string; page: number; typed?: boolean; text: string }[];
  /** What could not be read, or is not read by this tool yet. Never silently empty. */
  gaps: string[];
}

export type MatterAnswer =
  | { kind: "context"; context: MatterContext }
  /** `leftOut`: some that fit aren't among `matters`, because their client declined AI use. */
  | { kind: "choose"; why: "none_named" | "several" | "no_match"; asked: string | null; matters: MatterChoice[]; leftOut?: true }
  | { kind: "message"; text: string };

export interface MatterSource {
  /** The matters this link can open, most recent first, and which of them are for a client who declined AI use. */
  list(): Promise<(MatterChoice & { declined?: true })[]>;
  /** One of them, read in full; null when it is not there (or not this link's to read, or its client declined). */
  read(id: string, question: string | null): Promise<MatterContext | null>;
}

export interface MatterContextDeps {
  /** A member's firm, read as that member. */
  member(member: { userId: string; firmId: string }): MatterSource;
  /** The sample matter, for a demo link. */
  sample(): MatterSource;
}

export const MATTER_UNAVAILABLE_COPY = "Spector couldn't read this matter right now. Please try again.";
export const NO_MATTERS_COPY = "There are no matters to open yet. Add one in Spector first.";
export const DECLINED_MATTER_COPY = "Spector doesn't share a matter here when its client declined AI use. Open it in Spector instead.";
export const DECLINED_LEFT_OUT = "Matters whose client declined AI use aren't listed.";
/** The most matters offered to pick from. */
export const CHOICE_MAX = 8;
const TEXT_MAX = 600;

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The matters `asked` names. An exact name or number wins. Otherwise every word asked for must be a whole word of
 * the matter's name, number or client ("Smith" is not "Smithson"): the wrong matter opened is worse than a question.
 */
export function matchMatters<M extends MatterChoice>(all: M[], asked: string): M[] {
  const want = fold(asked);
  if (!want) return [];
  const exact = all.filter((m) => fold(m.name) === want || (m.number !== null && fold(m.number) === want) || m.id === asked.trim());
  if (exact.length > 0) return exact;
  const words = want.split(" ");
  return all.filter((m) => {
    const hay = ` ${fold(`${m.name} ${m.clientName} ${m.number ?? ""}`)} `;
    return words.every((w) => hay.includes(` ${w} `));
  });
}

const sourceOf = (link: ConnectorLink, deps: MatterContextDeps): MatterSource | null => {
  if (link.kind === "demo") return deps.sample();
  return link.ownerId && link.firmId ? deps.member({ userId: link.ownerId, firmId: link.firmId }) : null;
};

/** Opens the matter `asked` names, or says which to pick from. A failure answers one plain sentence. */
export async function matterContext(
  deps: MatterContextDeps,
  link: ConnectorLink,
  asked: string | undefined,
  question: string | undefined,
  /** The most of the question that is used: a sentence from an assistant, or a draft's opening pages. */
  questionMax = 500,
): Promise<MatterAnswer> {
  const source = sourceOf(link, deps);
  if (!source) return { kind: "message", text: MATTER_UNAVAILABLE_COPY };
  const name = typeof asked === "string" ? asked.trim().slice(0, 200) : "";
  const about = typeof question === "string" && question.trim() ? question.trim().slice(0, questionMax) : null;
  try {
    const all = await source.list();
    if (all.length === 0) return { kind: "message", text: NO_MATTERS_COPY };
    // A demo link has one matter: it is opened whatever was asked for.
    const found = link.kind === "demo" && all.length === 1 ? all : name ? matchMatters(all, name) : [];
    if (found.length !== 1) {
      const why = !name ? "none_named" : found.length === 0 ? "no_match" : "several";
      const fit = found.length > 1 ? found : all;
      const offered = fit.filter((m) => !m.declined);
      if (offered.length === 0) return { kind: "message", text: DECLINED_MATTER_COPY };
      return { kind: "choose", why, asked: name || null, matters: offered.slice(0, CHOICE_MAX), ...(offered.length < fit.length ? { leftOut: true } : {}) };
    }
    if (found[0]!.declined) return { kind: "message", text: DECLINED_MATTER_COPY };
    const context = await source.read(found[0]!.id, about);
    if (!context) return { kind: "message", text: MATTER_UNAVAILABLE_COPY };
    // A free link opened its sample matter for a name that is not the sample's: say so, first, so the sample's
    // made-up facts are never taken for the matter that was asked for.
    const other = link.kind === "demo" && name !== "" && matchMatters(all, name).length === 0;
    return { kind: "context", context: other ? { ...context, gaps: [otherMatterGap(name), ...context.gaps] } : context };
  } catch {
    // Never the error's own text: it could carry a client's name or a document's words.
    return { kind: "message", text: MATTER_UNAVAILABLE_COPY };
  }
}

/** Text cut at a word, with a mark that it was cut. */
export function clip(text: string, max = TEXT_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40))} […]`;
}

export const otherMatterGap = (asked: string) =>
  `"${asked}": not opened. A free link opens only Spector's sample matter, which is what is shown here. Sign in at Spector to open your own matters.`;

const choiceLine = (m: MatterChoice) => `- ${m.name}${m.number ? ` (${m.number})` : ""}, ${m.clientName}`;

export const CONTEXT_INSTRUCTION =
  "Use only what is above as this matter's facts, and say where each came from. Where two sources disagree, tell the lawyer and show both. Anything not above is not known from Spector: say so, never fill it in.";
export const SAMPLE_NOTICE = "This is Spector's sample matter. Its people, facts and papers are made up. Sign in at Spector to open your own matters.";

function section(title: string, lines: string[]): string[] {
  return lines.length > 0 ? ["", `${title}:`, ...lines] : [];
}

/** The answer in words, for an assistant that reads text and not the structured result. */
export function matterText(answer: MatterAnswer): string {
  if (answer.kind === "message") return answer.text;
  if (answer.kind === "choose") {
    const lead =
      answer.why === "none_named"
        ? "Which matter? These are the most recent."
        : answer.why === "several"
          ? `More than one matter matches "${answer.asked}". Ask the lawyer which one.`
          : `No matter matches "${answer.asked}". These are the most recent.`;
    return [lead, ...answer.matters.map(choiceLine), ...(answer.leftOut ? [DECLINED_LEFT_OUT] : []), "Call get_matter_context again with the matter's name or number."].join("\n");
  }
  const c = answer.context;
  const m = c.matter;
  const head = [
    `Matter: ${m.name}${m.number ? ` (${m.number})` : ""}`,
    `Client: ${m.clientName}`,
    [`Status: ${m.status}`, m.practiceArea ? `Practice area: ${m.practiceArea}` : null, m.jurisdiction ? `Jurisdiction: ${m.jurisdiction}` : null].filter(Boolean).join(" · "),
  ];
  if (m.summary) head.push(`Summary: ${m.summary}`);
  const lines = [
    ...(c.sample ? [SAMPLE_NOTICE, ""] : []),
    ...head,
    ...section("Parties", c.parties.map((p) => `- ${p.name}, ${p.role}`)),
    ...section("Fact sheet (approved by a lawyer)", c.facts.map((f) => `- ${f.label}: ${f.value}${f.source ? ` [from: ${f.source}]` : ""}`)),
    ...section("Agreements", c.agreements.flatMap((a) => [`- ${a.title} (${a.detail})`, ...a.terms.map((t) => `    ${t}`)])),
    ...section("Documents", c.documents.map((d) => `- ${d.title} (${d.detail})`)),
    ...section("Dates ahead", c.dates.map((d) => `- ${d.on}: ${d.title} (${d.kind})${d.note ? `. ${d.note}` : ""}`)),
    ...section("Notes and meetings", c.notes.map((n) => `- ${n.on}, ${n.title}: ${n.text}`)),
    ...section("From the record, for this question", c.passages.map((p) => `- ${p.file}, page ${p.page}${typedMark(p.typed)}: "${p.text}"`)),
    ...section("Not read", c.gaps.map((g) => `- ${g}`)),
    "",
    CONTEXT_INSTRUCTION,
  ];
  return lines.join("\n");
}
