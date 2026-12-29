import { bodyText, byKind, listStart } from "./body";
import { linkedWords, linkLength } from "./links";
import type { RecordKind } from "./links";
import type { MentionPick, MessageBody, Typed } from "./types";

/*
 * Slack-style markup, typed in the composer, becomes a message body (and a body becomes markup again for editing).
 *
 * Blocks, one per line as Slack keeps them: a paragraph; `> ` a quote; `- `, `* ` or `• ` a bulleted item; `1. ` a
 * numbered item, which keeps the number typed; a fenced block between lines of three backticks is code, kept exactly.
 * Inline: `*bold*`, `_italic_`, `~strike~` and `` `code` ``, which open only after a space or punctuation and close
 * only before one, with no space just inside, so `2*3*4`, `snake_case_name` and `a ~ b` stay plain. Two in a row are
 * no mark either: `____` is a blank to sign on. `[words](https://…)` are words that lead to an address. Inside code or
 * an address nothing else is read. A mention is `@Label` for a person picked from autocomplete (passed in `mentions`),
 * or `@here` / `@channel`, and for a record picked the same way it's that record's chip; each takes the marks around it.
 * A record can be a link's words too. In code and in an address, where there are no chips, it goes by its kind.
 */

export type Mark = "bold" | "italic" | "strike" | "code";
export const MARKS: readonly Mark[] = ["bold", "italic", "strike", "code"];

/** The message for what was typed, and its plain text. */
export function composeMessage(typed: Typed): { body: MessageBody; bodyText: string } {
  const body = parseMarkup(typed.text, typed.mentions);
  return { body, bodyText: bodyText(body) };
}

type Marked = { type: Mark } | { type: "link"; attrs: { href: string } };
type Inline =
  | { type: "text"; text: string; marks?: Marked[] }
  | { type: "hardBreak" }
  | { type: "mention"; attrs: { id: string; label: string }; marks?: Marked[] }
  | { type: "record"; attrs: { kind: RecordKind; id: string }; marks?: Marked[] };
type Para = { type: "paragraph"; content?: Inline[] };
type Block =
  | Para
  | { type: "blockquote"; content: Para[] }
  | { type: "bulletList"; content: { type: "listItem"; content: Para[] }[] }
  | { type: "orderedList"; attrs?: { start: number }; content: { type: "listItem"; content: Para[] }[] }
  | { type: "codeBlock"; content?: { type: "text"; text: string }[] };

const DELIMS: Record<string, Mark> = { "*": "bold", _: "italic", "~": "strike", "`": "code" };
const OPEN_BEFORE = /[\s([{"'“‘\-–—…/:;,.!?*_~]/u;
const CLOSE_AFTER = /[\s)\]}"'”’\-–—…/:;,.!?*_~]/u;

/** The people picked with @, and the records, by the character that stands for each. */
interface Picked {
  people: readonly MentionPick[];
  records: ReadonlyMap<string, MentionPick>;
}

/**
 * The text with one character for each record picked with @, one that nobody typed. What's read after this can't cut a
 * record's name in two, or leave it in a message as words for people who may not open it: it isn't there any more.
 */
function standIns(typed: string, picks: readonly MentionPick[]): { text: string } & Picked {
  const records = new Map<string, MentionPick>();
  const signs = new Map<MentionPick, string>();
  let code = 0xe000;
  const signOf = (pick: MentionPick) => {
    if (!signs.has(pick)) {
      while (typed.includes(String.fromCharCode(code))) code++;
      records.set(String.fromCharCode(code), pick);
      signs.set(pick, String.fromCharCode(code++));
    }
    return signs.get(pick)!;
  };
  let text = "";
  let from = 0;
  for (let at = typed.indexOf("@"); at !== -1; at = typed.indexOf("@", from)) {
    const rest = typed.slice(at + 1, at + 1 + LABEL_AT_MOST);
    // A person is named by a whole word. A record is one however it goes on: the "s" in "@Vendor NDAs" was typed after it.
    const pick = pickedAt(rest, picks) ?? (WIDE.test(rest) ? undefined : picks.find((p) => p.kind && rest.startsWith(p.label)));
    const to = at + 1 + (pick?.label.length ?? 0);
    text += typed.slice(from, at) + (pick?.kind ? signOf(pick) : typed.slice(at, to));
    from = to;
  }
  return { text: text + typed.slice(from), people: picks.filter((p) => !p.kind), records };
}

/** Text that stays as it is, with its records by their kind. */
function plainly(text: string, { records }: Picked): string {
  for (const [sign, { kind }] of records) text = text.replaceAll(sign, byKind(kind!));
  return text;
}

/** The body for what was typed. */
export function parseMarkup(typed: string, mentions: readonly MentionPick[] = []): MessageBody {
  const blocks: Block[] = [];
  // The longest name first, so "Sam Reyes" isn't read as "Sam"; of two people by one name, the last one picked.
  const { text, ...picks } = standIns(typed, mentions.filter((m) => m.label).reverse().sort((a, b) => b.label.length - a.label.length));
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const oneLine = /^```(.*?)```(.*)$/.exec(line);
    if (oneLine?.[1]!.trim()) {
      blocks.push({ type: "codeBlock", content: [{ type: "text", text: plainly(oneLine[1]!, picks) }] });
      // What follows the fence on its line is read as a line of its own.
      const rest = oneLine[2]!.trim();
      if (rest) lines[i--] = rest;
      continue;
    }
    if (line.startsWith("```") && !oneLine) {
      // A fenced block runs to the next line ending in a fence, or to the end.
      const held: string[] = line.slice(3) ? [line.slice(3)] : [];
      for (i++; i < lines.length; i++) {
        const l = lines[i]!;
        const before = beforeFence(l);
        if (before !== null) {
          if (before) held.push(before);
          break;
        }
        held.push(l);
      }
      const code = plainly(held.join("\n"), picks);
      blocks.push(code ? { type: "codeBlock", content: [{ type: "text", text: code }] } : { type: "codeBlock" });
      continue;
    }
    const quote = /^>(?: (.*))?$/.exec(line);
    if (quote) {
      const p = para(quote[1] ?? "", picks);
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
    const numbered = /^\s*(0|[1-9]\d{0,3})\. (.*)$/.exec(line);
    if (numbered) {
      const item = { type: "listItem" as const, content: [para(numbered[2]!, picks)] };
      const start = Number(numbered[1]);
      const last = blocks[blocks.length - 1];
      // Only the next number goes on the list: 3 then 7 are clauses, not items 3 and 4.
      if (last?.type === "orderedList" && start === listStart(last.attrs) + last.content.length) last.content.push(item);
      else blocks.push(start === 1 ? { type: "orderedList", content: [item] } : { type: "orderedList", attrs: { start }, content: [item] });
      continue;
    }
    blocks.push(para(line, picks));
  }
  return { type: "doc", content: blocks };
}

/** The text before the fence a line ends in, or null when it ends in none. */
function beforeFence(line: string): string | null {
  let text = line.trimEnd();
  if (!text.endsWith("```")) return null;
  while (text.endsWith("```")) {
    let end = text.length;
    while (text[end - 1] === "`") end--;
    text = text.slice(0, end).trimEnd();
  }
  return text;
}

function para(line: string, picks: Picked): Para {
  const content = inlines(line, picks);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

/** Reads a line's marks, links and mentions into `out`. Neighbours with the same marks are one run. */
function inlines(s: string, picks: Picked, marks: Marked[] = [], out: Inline[] = []): Inline[] {
  const write = (text: string, given: Marked[] = marks) => {
    const last = out[out.length - 1];
    if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(given)) last.text += text;
    else out.push({ type: "text", text, ...marked(given) });
  };
  const leads = marks.some((m) => m.type === "link");
  // Characters found to open nothing from here on, so a long paste of them is read once and not once each.
  const unclosed = new Set<string>();
  for (let i = 0; i < s.length; ) {
    const ch = s[i]!;
    const record = picks.records.get(ch);
    if (record) {
      out.push({ type: "record", attrs: { kind: record.kind!, id: record.id }, ...marked(marks) });
      i++;
      continue;
    }
    const link = linkLength(s, i);
    if (link) {
      write(plainly(s.slice(i, i + link), picks));
      i += link;
      continue;
    }
    const words = leads ? null : linkedWords(s, i);
    if (words) {
      const href = plainly(words.href, picks);
      if (words.words === words.href) write(href);
      else inlines(words.words, picks, [...marks, { type: "link", attrs: { href } }], out);
      i = words.end;
      continue;
    }
    const prev = i === 0 ? " " : s[i - 1]!;
    const mark = DELIMS[ch];
    if (mark && !marks.some((m) => m.type === mark) && !unclosed.has(ch) && alone(s, i) && OPEN_BEFORE.test(prev) && s[i + 1] && !/\s/.test(s[i + 1]!)) {
      const end = closing(s, i + 1, ch);
      if (end === -1) unclosed.add(ch);
      else {
        const inner = s.slice(i + 1, end);
        if (mark === "code") write(plainly(inner, picks), [...marks, { type: mark }]);
        else inlines(inner, picks, [...marks, { type: mark }], out);
        i = end + 1;
        continue;
      }
    }
    if (ch === "@" && !leads && OPEN_BEFORE.test(prev)) {
      const rest = s.slice(i + 1, i + 1 + LABEL_AT_MOST);
      const pick = pickedAt(rest, picks.people);
      const special = pick ? null : WIDE.exec(rest);
      if (special || pick) {
        out.push({ type: "mention", attrs: special ? { id: special[1]!, label: special[1]! } : { id: pick!.id, label: pick!.name || pick!.label }, ...marked(marks) });
        i += 1 + (special ? special[1]! : pick!.label).length;
        continue;
      }
    }
    write(ch);
    i++;
  }
  return out;
}

/** How long what's typed for a pick can be: `pickLabel`'s longest, where a character can count as two. */
export const LABEL_AT_MOST = 400;
const WIDE = /^(here|channel)\b/;

/**
 * Words that notify no one: each @ that would call a whole conversation is only a word, as the parser reads it. An
 * address keeps its own. An underscore after it may be the end of italics.
 */
export function noCall(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; ) {
    const end = linkedWords(s, i)?.end ?? i + (linkLength(s, i) || 1);
    out += s.slice(i, end);
    if (s[i] === "@" && (i === 0 || OPEN_BEFORE.test(s[i - 1]!)) && /^(here|channel)(\b|_)/.test(s.slice(i + 1, i + 9))) out += "\u2060";
    i = end;
  }
  return out;
}

/** The pick that what follows an @ names, whole. */
export const pickedAt = (rest: string, picks: readonly MentionPick[]) => picks.find((p) => rest.startsWith(p.label) && !/[\p{L}\p{N}]/u.test(rest[p.label.length] ?? " "));
const marked = (marks: Marked[]) => (marks.length ? { marks } : {});

/** Whether a mark's character stands by itself, with none of its own beside it. */
const alone = (s: string, i: number) => s[i - 1] !== s[i] && s[i + 1] !== s[i];

/** Where a mark opened just before `from` closes; -1 when it doesn't. One of its characters inside a link isn't it. */
function closing(s: string, from: number, ch: string): number {
  for (let j = from; j < s.length; j++) {
    if (ch !== "`") j += linkLength(s, j);
    if (s[j] !== ch || !alone(s, j) || /\s/.test(s[j - 1]!)) continue;
    const after = s[j + 1];
    if (after === undefined || CLOSE_AFTER.test(after)) return j;
  }
  return -1;
}

type AnyNode = { type?: string; text?: string; attrs?: Record<string, unknown>; content?: AnyNode[]; marks?: { type: string; attrs?: { href?: string } }[] };

const MARK_CHAR: Record<string, string> = { bold: "*", italic: "_", strike: "~", code: "`" };

/** The mention in a body that reaches a whole conversation, or null. @channel goes before @here: it reaches more people. */
export function wideMention(body: MessageBody): "channel" | "here" | null {
  const ids = new Set<unknown>();
  const visit = (n: AnyNode) => {
    if (n.type === "mention") ids.add(n.attrs?.id);
    n.content?.forEach(visit);
  };
  visit(body as AnyNode);
  return ids.has("channel") ? "channel" : ids.has("here") ? "here" : null;
}

/**
 * What to type for a body again, to edit it: its markup, and the people and records it names. Typed as it is, it's the
 * same body. `titles` has what each record is called, by id, for those the reader may open; another goes by its kind.
 */
export function toMarkup(body: MessageBody, titles: ReadonlyMap<string, string> = new Map()): Typed {
  const mentions: MentionPick[] = [];
  const lines: string[] = [];
  const line = (p: AnyNode | undefined) => inlineMarkup(p?.content ?? [], mentions, titles);
  for (const b of body.content as AnyNode[]) {
    const kids = b.content ?? [];
    if (b.type === "paragraph") lines.push(line(b));
    else if (b.type === "blockquote") for (const p of kids) lines.push(`> ${line(p)}`);
    else if (b.type === "bulletList") for (const li of kids) lines.push(`- ${line(li.content?.[0])}`);
    else if (b.type === "orderedList") kids.forEach((li, k) => lines.push(`${listStart(b.attrs) + k}. ${line(li.content?.[0])}`));
    else if (b.type === "codeBlock") lines.push("```", kids[0]?.text ?? "", "```");
  }
  return { text: lines.join("\n"), mentions };
}

/** What a mark is written as, before and after. */
const signs = (m: { type: string; attrs?: { href?: string } }) => {
  const char = MARK_CHAR[m.type] ?? "";
  return m.type === "link" ? { mark: `](${m.attrs?.href})`, open: "[", close: `](${m.attrs?.href})` } : { mark: char, open: char, close: char };
};

/** How long what's typed for a pick can be. A record's title can be longer. */
const PICK_AT_MOST = 190;

/** A label for a pick: what it's called, on one line, and its own among the others. The second "Sam Reyes" is typed "Sam Reyes (2)". */
export function pickLabel(picks: readonly MentionPick[], id: string, called: string): string {
  const had = picks.find((p) => p.id === id);
  if (had) return had.label;
  const label = [...called.replace(/\s+/g, " ").trim()].slice(0, PICK_AT_MOST).join("").trim();
  let own = label;
  for (let n = 2; picks.some((p) => p.label === own); n++) own = `${label} (${n})`;
  return own;
}

/** A line's runs as markup, a mark that neighbours share written once around them all. Adds whom, and what, it names. */
function inlineMarkup(nodes: AnyNode[], mentions: MentionPick[], titles: ReadonlyMap<string, string>): string {
  let out = "";
  let open: ReturnType<typeof signs>[] = [];
  for (const n of nodes) {
    let text = n.type === "hardBreak" ? "\n" : (n.text ?? "");
    if (n.type === "mention" || n.type === "record") {
      const id = String(n.attrs?.id ?? "");
      const kind = n.type === "record" ? (n.attrs?.kind as RecordKind) : undefined;
      const called = String((kind ? titles.get(id) : n.attrs?.label) || (kind ?? id));
      const wide = !kind && (id === "here" || id === "channel");
      const label = pickLabel(mentions, id, called);
      if (!wide && !mentions.some((m) => m.id === id)) mentions.push({ id, label, ...(kind ? { kind } : {}) });
      text = `@${wide ? id : label}`;
    }
    const marks = (n.marks ?? []).map(signs);
    let same = 0;
    while (same < open.length && open[same]!.mark === marks[same]?.mark) same++;
    // Inside a mark that goes on, another opens after a space or punctuation and closes before one, but for a link, whose
    // brackets do either anywhere. Elsewhere, all start again.
    const opens = same === marks.length || marks[same]!.open === "[" || OPEN_BEFORE.test(out.slice(-1));
    const closes = same === open.length || open[same]!.open === "[" || CLOSE_AFTER.test(text[0] ?? "");
    if (!opens || !closes) same = 0;
    out += open.slice(same).reverse().map((m) => m.close).join("") + marks.slice(same).map((m) => m.open).join("") + text;
    open = marks;
  }
  return out + open.reverse().map((m) => m.close).join("");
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
