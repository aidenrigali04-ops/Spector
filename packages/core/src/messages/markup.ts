import type { MessageBody } from "./types";

/*
 * Slack-style markup, typed in the composer, becomes a message body (and a body becomes markup again for editing).
 *
 * Blocks, one per line as Slack keeps them: a paragraph; `> ` a quote; `- `, `* ` or `• ` a bulleted item; `1. ` a
 * numbered item; a fenced block between lines of three backticks is code, kept exactly. Inline: `*bold*`, `_italic_`,
 * `~strike~` and `` `code` ``, which open only after a space or punctuation and close only before one, with no space
 * just inside, so `2*3*4`, `snake_case_name` and `a ~ b` stay plain. Inside code nothing else is read. A mention is
 * `@Label` for a person picked from autocomplete (passed in `mentions`), or `@here` / `@channel`.
 */

export type Mark = "bold" | "italic" | "strike" | "code";
export const MARKS: readonly Mark[] = ["bold", "italic", "strike", "code"];

export interface MentionPick {
  id: string;
  label: string;
}

type Inline =
  | { type: "text"; text: string; marks?: { type: Mark }[] }
  | { type: "hardBreak" }
  | { type: "mention"; attrs: { id: string; label: string } };
type Para = { type: "paragraph"; content?: Inline[] };
type Block =
  | Para
  | { type: "blockquote"; content: Para[] }
  | { type: "bulletList"; content: { type: "listItem"; content: Para[] }[] }
  | { type: "orderedList"; attrs?: { start: number }; content: { type: "listItem"; content: Para[] }[] }
  | { type: "codeBlock"; content?: { type: "text"; text: string }[] };

const DELIMS: Record<string, Mark> = { "*": "bold", _: "italic", "~": "strike", "`": "code" };
const OPEN_BEFORE = /[\s([{"'“‘\-/:;,.!?*_~]/u;
const CLOSE_AFTER = /[\s)\]}"'”’\-/:;,.!?*_~]/u;

/** The body for what was typed. */
export function parseMarkup(text: string, mentions: readonly MentionPick[] = []): MessageBody {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const picks = [...mentions].filter((m) => m.label).sort((a, b) => b.label.length - a.label.length);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("```")) {
      const one = /^```(.+?)```\s*$/.exec(line);
      let code: string;
      if (one) code = one[1]!;
      else {
        // A fenced block runs to the next line ending in a fence, or to the end.
        const held: string[] = line.slice(3) ? [line.slice(3)] : [];
        let j = i + 1;
        for (; j < lines.length; j++) {
          const l = lines[j]!;
          if (/```\s*$/.test(l)) {
            const before = l.replace(/```\s*$/, "");
            if (before) held.push(before);
            break;
          }
          held.push(l);
        }
        i = j;
        code = held.join("\n");
      }
      blocks.push(code ? { type: "codeBlock", content: [{ type: "text", text: code }] } : { type: "codeBlock" });
      continue;
    }
    const quote = /^> ?(.*)$/.exec(line);
    if (quote && line.startsWith(">")) {
      const p = para(quote[1]!, picks);
      const last = blocks[blocks.length - 1];
      if (last?.type === "blockquote") last.content.push(p);
      else blocks.push({ type: "blockquote", content: [p] });
      continue;
    }
    const bullet = /^\s*[-*•] (.*)$/.exec(line);
    if (bullet) {
      const item = { type: "listItem" as const, content: [para(bullet[1]!, picks)] };
      const last = blocks[blocks.length - 1];
      if (last?.type === "bulletList") last.content.push(item);
      else blocks.push({ type: "bulletList", content: [item] });
      continue;
    }
    const numbered = /^\s*(\d{1,4})[.)] (.*)$/.exec(line);
    if (numbered) {
      const item = { type: "listItem" as const, content: [para(numbered[2]!, picks)] };
      const last = blocks[blocks.length - 1];
      if (last?.type === "orderedList") last.content.push(item);
      else {
        const start = Number(numbered[1]);
        blocks.push(start === 1 ? { type: "orderedList", content: [item] } : { type: "orderedList", attrs: { start }, content: [item] });
      }
      continue;
    }
    blocks.push(para(line, picks));
  }
  return { type: "doc", content: blocks };
}

function para(line: string, picks: readonly MentionPick[]): Para {
  const content = inlines(line, picks);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

/** Text with marks and mentions. */
function inlines(s: string, picks: readonly MentionPick[], marks: Mark[] = []): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push(marks.length ? { type: "text", text: buf, marks: marks.map((type) => ({ type })) } : { type: "text", text: buf });
    buf = "";
  };
  for (let i = 0; i < s.length; ) {
    const ch = s[i]!;
    const prev = i === 0 ? " " : s[i - 1]!;
    const mark = DELIMS[ch];
    if (mark && !marks.includes(mark) && OPEN_BEFORE.test(prev) && s[i + 1] && !/\s/.test(s[i + 1]!)) {
      const end = closing(s, i + 1, ch);
      if (end > i + 1) {
        flush();
        const inner = s.slice(i + 1, end);
        if (mark === "code") {
          const m = [...marks, "code" as const];
          out.push({ type: "text", text: inner, marks: m.map((type) => ({ type })) });
        } else out.push(...inlines(inner, picks, [...marks, mark]));
        i = end + 1;
        continue;
      }
    }
    if (ch === "@" && OPEN_BEFORE.test(prev) && !marks.includes("code")) {
      const rest = s.slice(i + 1);
      const special = /^(here|channel)\b/.exec(rest);
      const pick = special ? null : picks.find((p) => rest.startsWith(p.label) && !/[\p{L}\p{N}]/u.test(rest[p.label.length] ?? " "));
      if (special || pick) {
        flush();
        const attrs = special ? { id: special[1]!, label: special[1]! } : { id: pick!.id, label: pick!.label };
        out.push({ type: "mention", attrs });
        i += 1 + attrs.label.length;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function closing(s: string, from: number, ch: string): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] !== ch) continue;
    if (/\s/.test(s[j - 1]!)) continue;
    const after = s[j + 1];
    if (after === undefined || CLOSE_AFTER.test(after)) return j;
  }
  return -1;
}

type AnyNode = { type?: string; text?: string; attrs?: Record<string, unknown>; content?: AnyNode[]; marks?: { type: string }[] };

const MARK_CHAR: Record<string, string> = { bold: "*", italic: "_", strike: "~", code: "`" };

/** Markup for a body, to edit it again; and the mentions it holds, so they stay mentions. */
export function toMarkup(body: MessageBody): { text: string; mentions: MentionPick[] } {
  const mentions: MentionPick[] = [];
  const inline = (nodes: AnyNode[] | undefined) =>
    (nodes ?? [])
      .map((n) => {
        if (n.type === "hardBreak") return "\n";
        if (n.type === "mention") {
          const id = String(n.attrs?.id ?? "");
          const label = String(n.attrs?.label || id);
          if (id !== "here" && id !== "channel" && !mentions.some((m) => m.id === id)) mentions.push({ id, label });
          return `@${label}`;
        }
        if (n.type === "record") return String(n.attrs?.label ?? "");
        if (n.type !== "text") return "";
        const ms = (n.marks ?? []).map((m) => MARK_CHAR[m.type] ?? "").join("");
        return ms + (n.text ?? "") + [...ms].reverse().join("");
      })
      .join("");
  const lines: string[] = [];
  for (const b of body.content as AnyNode[]) {
    if (b.type === "paragraph") lines.push(inline(b.content));
    else if (b.type === "blockquote") for (const p of b.content ?? []) lines.push(`> ${inline(p.content)}`);
    else if (b.type === "bulletList") for (const li of b.content ?? []) lines.push(`- ${inline(li.content?.[0]?.content)}`);
    else if (b.type === "orderedList") {
      const start = Number(b.attrs?.start ?? 1);
      (b.content ?? []).forEach((li, k) => lines.push(`${start + k}. ${inline(li.content?.[0]?.content)}`));
    } else if (b.type === "codeBlock") lines.push("```", b.content?.[0]?.text ?? "", "```");
  }
  return { text: lines.join("\n"), mentions };
}

/** Wraps the selection in a mark's characters (the toolbar and ⌘B, ⌘I, ⌘⇧X, ⌘⇧C). Returns the new text and selection. */
export function wrapSelection(text: string, start: number, end: number, mark: Mark): { text: string; start: number; end: number } {
  const c = MARK_CHAR[mark]!;
  const sel = text.slice(start, end);
  // Already wrapped: unwrap.
  if (text.slice(start - 1, start) === c && text.slice(end, end + 1) === c) {
    return { text: text.slice(0, start - 1) + sel + text.slice(end + 1), start: start - 1, end: end - 1 };
  }
  return { text: text.slice(0, start) + c + sel + c + text.slice(end), start: start + 1, end: end + 1 };
}

/** Starts each selected line with a block's prefix (quote, bulleted or numbered list); a second press removes it. */
export function prefixLines(text: string, start: number, end: number, kind: "quote" | "bullet" | "number" | "codeBlock") {
  if (kind === "codeBlock") {
    const sel = text.slice(start, end);
    const inserted = "```\n" + sel + "\n```";
    return { text: text.slice(0, start) + inserted + text.slice(end), start: start + 4, end: start + 4 + sel.length };
  }
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const toNl = text.indexOf("\n", end);
  const to = toNl === -1 ? text.length : toNl;
  const lines = text.slice(from, to).split("\n");
  const re = kind === "quote" ? /^> / : kind === "bullet" ? /^- / : /^\d+\. /;
  const all = lines.every((l) => re.test(l));
  const next = lines.map((l, k) => (all ? l.replace(re, "") : (kind === "quote" ? "> " : kind === "bullet" ? "- " : `${k + 1}. `) + l)).join("\n");
  const out = text.slice(0, from) + next + text.slice(to);
  return { text: out, start: from, end: from + next.length };
}
