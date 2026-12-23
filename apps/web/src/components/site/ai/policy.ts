/*
 * The one-page AI policy on /ai-for-law-firms. The words follow "The one-page policy" in the library's guide to AI for
 * small firms, with the two rules a firm with walls and more people needs. `{firm}`, `{tool}` and `{person}` are the
 * reader's own answers.
 */
export interface PolicyChoices {
  firm: string;
  tool: string;
  person: string;
  /** Files papers in California, where a statute adds to this from January 1, 2027. */
  california: boolean;
  /** Its engagement letters tell clients about AI. */
  letters: boolean;
  /** Some of its clients have said no. */
  refused: boolean;
}
export type Blank = "firm" | "tool" | "person";
export const BLANKS: Record<Blank, string> = { firm: "[Your firm]", tool: "[the tool]", person: "[a name]" };
export const POLICY_START: PolicyChoices = { firm: "", tool: "", person: "", california: false, letters: true, refused: false };

export const POLICY_TITLE = "How {firm} uses AI";
export const POLICY_SIGNED = "I’ve read this, and I’ll follow it.";

export interface PolicyRule {
  head: string;
  body: string;
}
export function policyRules(c: PolicyChoices): PolicyRule[] {
  const clients = [c.letters ? "Our engagement letters say that we use AI. If a client asks how, we tell them." : "If a client asks whether we use AI, we tell them.", ...(c.refused ? ["Some clients have said no. Ask {person} who they are before you attach anything of theirs."] : [])];
  const courts = ["Before you file, look up the judge’s rules on AI and follow them.", ...(c.california ? ["In California, tell the court when AI helped with the paper. The lawyer who files it has personally checked every citation."] : [])];
  return [
    { head: "One tool", body: "We use {tool}, through the firm’s account. Client information may go into it. It doesn’t go into any other AI tool, and never into a personal account." },
    { head: "Read it first", body: "Whoever sends the work reads all of it first. Once it leaves the office, it’s our work, mistakes included." },
    { head: "Open every citation", body: "A lawyer opens each case, statute and quotation before it’s sent or filed, however it was found." },
    { head: "Stay on your side of a wall", body: "If you’re screened from a matter, don’t ask AI about it, and don’t attach its papers." },
    { head: "Courts", body: courts.join(" ") },
    { head: "Clients", body: clients.join(" ") },
    { head: "Bills", body: "We bill for the time we spend, checking included. We don’t bill for time AI saved." },
    { head: "Mistakes", body: "Tell {person} the same day. Nobody is in trouble for reporting one." },
  ];
}

/** A line split where the reader's own answers go. */
export function parts(line: string, c: PolicyChoices): { text: string; blank?: Blank; filled?: boolean }[] {
  return line
    .split(/(\{(?:firm|tool|person)\})/)
    .filter(Boolean)
    .map((p) => {
      if (!p.startsWith("{")) return { text: p };
      const blank = p.slice(1, -1) as Blank;
      const said = c[blank].trim();
      return { text: said || BLANKS[blank], blank, filled: said !== "" };
    });
}
const said = (line: string, c: PolicyChoices) => parts(line, c).map((p) => p.text).join("");

export function policyText(c: PolicyChoices): string {
  return [said(POLICY_TITLE, c), "", ...policyRules(c).flatMap((r, i) => [`${i + 1}. ${r.head}. ${said(r.body, c)}`, ""]), POLICY_SIGNED, "", "Name ____________________    Date ____________"].join("\n");
}
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
/** The same page with its headings, for a word processor. */
export function policyHtml(c: PolicyChoices): string {
  const rules = policyRules(c).map((r) => `<li><b>${esc(r.head)}.</b> ${esc(said(r.body, c))}</li>`);
  return `<h1>${esc(said(POLICY_TITLE, c))}</h1><ol>${rules.join("")}</ol><p>${esc(POLICY_SIGNED)}</p><p>Name ____________________ &nbsp; Date ____________</p>`;
}
