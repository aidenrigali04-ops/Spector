import type { CheckKind, CheckOutcome } from "@spector/core";
import { lawCitationText, uscCitations, type LawSection, type LawText } from "@spector/sources";

/**
 * A United States Code citation, checked against our own copy of the Code (code only, no model): whether the
 * section is in the Code, whether it is still in force, whether the levels cited are in it, and whether words
 * quoted from it are its words. Whether it supports the sentence is not judged here.
 */

export interface StatuteCheck {
  kind: CheckKind;
  outcome: CheckOutcome;
  reason: string;
  evidenceText?: string;
}

export const STATUTE_SUPPORT_COPY = "Whether the section says what the sentence says isn't checked yet";
const EVIDENCE_CHARS = 600;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-17" as "Dec 17, 2026". */
export function dayInWords(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}, ${m[1]}` : iso;
}

/** Words for comparing: one case, straight quotes, plain hyphens, single spaces. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[–—‑]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether a quotation is the section's words. An ellipsis stands for words left out, so each piece must be
 * there, in order; a bracketed alteration ("[the] court") matches any word or none.
 */
export function quotedFromSection(quoted: string, body: string): boolean {
  const text = plain(body);
  const pieces = plain(quoted)
    .replace(/^["']+|["'.,;:]+$/g, "")
    .split(/\s*(?:\.\s?\.\s?\.\s?\.?|…)\s*/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  if (pieces.length === 0) return false;
  let from = 0;
  for (const piece of pieces) {
    const parts = piece.split(/\s*\[[^\]]*\]\s*/).filter((p) => p !== "");
    if (parts.length === 0) continue;
    const pattern = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^.;]{0,40}?");
    const found = new RegExp(pattern).exec(text.slice(from));
    if (!found) return false;
    from += found.index + found[0].length;
  }
  return true;
}

/** Whether the levels cited below a section ("(b)(1)") are in its text, each after the one before. */
export function hasSubsections(body: string, subsections: readonly string[]): boolean {
  let from = 0;
  for (const s of subsections) {
    const at = body.indexOf(`(${s})`, from);
    if (at < 0) return false;
    from = at + s.length + 2;
  }
  return true;
}

const GONE: Readonly<Record<string, string>> = {
  repealed: "was repealed",
  omitted: "was omitted from the Code",
  transferred: "was moved to another section",
  reserved: "is reserved and has no text",
};

/**
 * The six checks for a citation to the United States Code. Null when the citation names no Code section this
 * reads, or the Code cannot be read now: the caller then says it was not checked.
 */
export async function statuteChecks(c: { rawText: string; fullText: string; quotedText: string | null }, law: LawText): Promise<StatuteCheck[] | null> {
  const cite = uscCitations(c.fullText || c.rawText)[0] ?? uscCitations(c.rawText)[0];
  if (!cite) return null;
  const got = await law.section(cite).catch(() => null);
  if (!got) return null;
  const name = lawCitationText({ title: cite.title, section: cite.section });
  const asOf = `the United States Code, current through ${dayInWords(got.release.through)}`;
  const support: StatuteCheck = { kind: "proposition_support", outcome: "out_of_coverage", reason: STATUTE_SUPPORT_COPY };
  if (got.sections.length === 0) {
    const reason = `No section ${cite.section} in Title ${cite.title} of ${asOf}`;
    return [
      { kind: "existence", outcome: "fail", reason },
      ...(["metadata", "pin_cite", "quote_fidelity", "treatment"] as const).map((kind) => ({ kind, outcome: "not_applicable" as const, reason: "Skipped because the section wasn't found" })),
      support,
    ];
  }
  // The text in force: the first the Code prints that has words; a later one is a version not yet in effect.
  const section: LawSection = got.sections.find((s) => s.body !== "") ?? got.sections[0]!;
  const gone = section.body === "" || section.status !== "";
  const evidence = `${name}. ${section.heading}\n${section.body}`.slice(0, EVIDENCE_CHARS);
  const results: StatuteCheck[] = [
    { kind: "existence", outcome: "pass", reason: `${name} is in ${asOf}`, evidenceText: evidence },
    { kind: "metadata", outcome: "pass", reason: section.heading ? `The Code heads it "${section.heading}"` : "The title and section match the Code" },
  ];
  if (cite.subsections.length === 0) results.push({ kind: "pin_cite", outcome: "not_applicable", reason: "No subsection is cited" });
  else if (gone) results.push({ kind: "pin_cite", outcome: "not_applicable", reason: "The section has no text in the Code now" });
  else {
    const levels = cite.subsections.map((s) => `(${s})`).join("");
    results.push(
      hasSubsections(section.body, cite.subsections)
        ? { kind: "pin_cite", outcome: "pass", reason: `The section has a subsection ${levels}` }
        : { kind: "pin_cite", outcome: "fail", reason: `The section has no subsection ${levels} in the Code now` },
    );
  }
  if (!c.quotedText) results.push({ kind: "quote_fidelity", outcome: "not_applicable", reason: "Nothing is quoted" });
  else if (gone) results.push({ kind: "quote_fidelity", outcome: "uncertain", reason: "The section has no text in the Code now, so the quotation can't be compared" });
  else
    results.push(
      quotedFromSection(c.quotedText, `${section.heading} ${section.body.replace(/\n/g, " ")}`)
        ? { kind: "quote_fidelity", outcome: "pass", reason: "The quoted words are in the section" }
        : { kind: "quote_fidelity", outcome: "fail", reason: "The quoted words are not in the section as the Code prints it now" },
    );
  results.push(support);
  results.push(
    gone
      ? { kind: "treatment", outcome: "warn", reason: `${name} ${GONE[section.status] ?? "has no text in the Code now"} (${asOf})` }
      : got.sections.length > 1
        ? { kind: "treatment", outcome: "warn", reason: `The Code prints more than one text of ${name}: an amendment is not yet in effect (${asOf})` }
        : { kind: "treatment", outcome: "pass", reason: `In force in ${asOf}. Court decisions on the section are not checked` },
  );
  return results;
}
