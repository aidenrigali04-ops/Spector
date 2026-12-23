import { roleLabel, type TemplateCategory, type TemplateRole } from "@spector/core/agreements";
import { sheetOf, type Template } from "./catalog";
import { nameless, resolve, type Line, type Run, type Values } from "./format";

/*
 * A template someone filled in on the site, as one of their firm's own in Agreements (S18): the text in the markup
 * Agreements keeps (packages/core/src/agreements/markup.ts), with a signature and a date for everyone who signs it. A
 * blank they left empty stays a blank there: a variable, which Spector asks for before the agreement can be sent.
 */

/** What Spector knows already, in a law office's own paperwork: these fill themselves from the client's record. */
const KNOWN: Record<string, string> = { client: "Client.Name", client_address: "Client.Address", firm: "Firm.Name", lawyer: "Lawyer.Name", matter: "Matter.Name", date: "Agreement.Date" };

const CATEGORY: Record<string, TemplateCategory> = {
  "engagement-letter-hourly": "engagement",
  "limited-scope-agreement": "engagement",
  "ai-use-consent": "engagement",
  "flat-fee-agreement": "fees",
  "contingency-fee-agreement": "fees",
  "third-party-payer-letter": "fees",
  "co-counsel-agreement": "fees",
  "conflict-waiver": "conflicts",
  "joint-representation-consent": "conflicts",
  "mutual-nda": "confidentiality",
  "one-way-nda": "confidentiality",
  "employee-confidentiality-agreement": "confidentiality",
};

/** "First side's state, type and address" as a variable's name: `Terms.FirstSidesStateTypeAndAddress`. */
const variable = (label: string) =>
  `Terms.${
    label
      .normalize("NFKD")
      .replace(/[’']/g, "")
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((w) => w[0]!.toUpperCase() + w.slice(1))
      .join("")
      .replace(/^\d+/, "") || "Blank"
  }`;

/** What someone typed can't read as markup: no doubled stars, brackets or braces. */
const typed = (s: string) => s.replace(/\*{2,}/g, "*").replace(/([[\]{}])\1+/g, "$1");
/** A paragraph that only happens to open like a heading or a list ("# 5", "- see below") stays a paragraph. */
const guarded = (s: string) => s.replace(/^(#{1,3}|-|\d{1,9}\.) /, "$1\u00a0");

export function firmTemplate(t: Template, values: Values): { name: string; category: TemplateCategory; description: string; roles: TemplateRole[]; markup: string } {
  const sheet = sheetOf(t);
  const lines = resolve(sheet, values).flatMap((p) => p.lines);
  const known = t.shelf.slug === "law-office" ? KNOWN : {};

  /** Its words, with bold kept. `apart` is what stands for a new line. */
  const say = (runs: Run[], apart: "\n" | " " = "\n", bold = true): string => {
    const rows: { text: string; bold: boolean }[][] = [[]];
    const add = (text: string, on: boolean) => {
      const row = rows.at(-1)!;
      const last = row.at(-1);
      if (!text) return;
      if (last?.bold === on) last.text += text;
      else row.push({ text, bold: on });
    };
    for (const r of runs) {
      const on = bold && Boolean(r.bold);
      if (r.line) rows.push([]);
      else if (r.empty) add(`{{${known[r.from ?? ""] ?? variable(r.text)}}}`, on);
      else
        typed(r.text)
          .split(/\n+/)
          .forEach((part, i) => {
            if (i) rows.push([]);
            // Inside bold a lone star would end it.
            add(on ? part.replaceAll("*", "") : part, on);
          });
    }
    const marked = (r: { text: string; bold: boolean }) => (r.bold ? r.text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a: string, b: string, c: string) => (b ? `${a}**${b}**${c}` : a + c)) : r.text);
    return rows
      .map((row) => row.map(marked).join("").trim())
      .filter(Boolean)
      .join(apart);
  };

  const signs = lines.filter((l) => l.k === "sign");
  const keys = [...new Set(signs.map((l) => l.role!))];
  /** A box is ticked by whoever signs under it. */
  const ticks = (at: number) => lines.slice(at).find((l) => l.k === "sign")?.role ?? keys[0];

  const blocks: string[] = [];
  let open: Line["k"] | null = null;
  /** Lines of one list stay in one block, so they're numbered and spaced as one. */
  const item = (k: Line["k"], text: string) => {
    if (open === k) blocks[blocks.length - 1] += `\n${text}`;
    else blocks.push(text);
    open = k;
  };
  let heads: string[] = [];
  lines.forEach((l, at) => {
    const label = l.label ? `${l.label} ` : "";
    if (l.k === "bullet") return item("bullet", `- ${say(l.runs, " ")}`);
    if (l.k === "number") return item("number", `${label}${say(l.runs, " ")}`);
    if (l.k === "head") {
      heads = (l.cells ?? []).map((c) => say(c, " ", false));
      open = null;
      return;
    }
    if (l.k === "row") {
      // Agreements has no tables: a row reads as a line of a list, each cell after what its column is.
      if (lines[at - 1]?.k !== "row" && lines[at - 1]?.k !== "head") heads = [];
      const [first = "", ...rest] = (l.cells ?? []).map((c) => say(c, " ", false));
      const said = rest.map((c, i) => (c && rest.length > 1 && heads[i + 1] ? `${heads[i + 1]}: ${c}` : c)).filter(Boolean);
      if (first || said.length) item("row", `- ${[first && said.length ? `**${first.replaceAll("*", "")}:**` : first, said.join("; ")].filter(Boolean).join(" ")}`);
      return;
    }
    open = null;
    if (l.k === "sign") {
      const who = say(l.runs, " ", false).replace(/_+/g, "").trim().replace(/:$/, "");
      blocks.push(`**${who.replaceAll("*", "") || roleLabel(l.role!)}**`, `[[signature:${l.role}]]`);
      // A person signing for themselves has no title to give.
      if (l.forCompany) blocks.push(`Name: [[name:${l.role}]]`, `Title: [[text?:${l.role}:Title]]`);
      else if (nameless(l.runs)) blocks.push(`Name: [[name:${l.role}]]`);
      blocks.push(`Date: [[date:${l.role}]]`);
      return;
    }
    const text = say(l.runs, ["title", "heading", "plain", "part"].includes(l.k) ? " " : "\n", !["title", "heading", "plain", "part"].includes(l.k));
    if (l.k === "title") blocks.push(`# ${text}`);
    else if (l.k === "heading") blocks.push(`## ${label}${text}`);
    else if (l.k === "part") blocks.push(`## ${l.label}: ${text}`);
    else if (l.k === "plain") blocks.push(`### ${text}`);
    else if (l.k === "box") blocks.push(`[[checkbox:${ticks(at)}]] ${text}`);
    else if (text) blocks.push(label ? `${label}${text}` : guarded(text));
  });

  return {
    name: t.name,
    category: CATEGORY[t.slug] ?? "other",
    description: t.use,
    roles: keys.map((key) => ({ key, label: roleLabel(key), kind: "signer" })),
    markup: blocks.join("\n\n"),
  };
}
