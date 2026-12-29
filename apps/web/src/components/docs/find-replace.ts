import { REPLACE_ALL_BUDGET_MS, findPattern, lineAround, searchText } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Transaction } from "@tiptap/pm/state";
import { marksAsTheyAre } from "./extensions/drafted";
import { currentMatch, findKey, findStateOf, type FindAction } from "./extensions/find-highlight";
import { textIndex, toDocRange, toTextOffset } from "./text-index";

/*
 * Replace and Replace all, as Google Docs': the current match, or every match, becomes the
 * replacement, set in the formatting of the text it replaces. With Use regular expressions, $1 to
 * $99, $<name>, $& and $$ in the replacement are filled from the match as JavaScript's replace fills
 * them (the match read again in its own line, as find read it); otherwise the replacement is the text
 * as typed. Each is one undo step of its own. A document that can't be edited replaces nothing.
 * Replace all is asked for once, so its search gets far longer than find's live one
 * (REPLACE_ALL_BUDGET_MS), but not forever: at 10,000 matches, or when a slow expression runs out
 * of time, it replaces what it found and says more remain.
 */

/** The replacement with the match's groups filled in, as String.prototype.replace reads "$1". */
export function expandReplacement(template: string, match: RegExpExecArray, line: string): string {
  const groups = match.length - 1;
  return template.replace(
    /\$(\$|&|`|'|\d{1,2}|<([^>]*)>)/g,
    (token, what: string, name: string | undefined) => {
      if (what === "$") return "$";
      if (what === "&") return match[0];
      if (what === "`") return line.slice(0, match.index);
      if (what === "'") return line.slice(match.index + match[0].length);
      if (name !== undefined) return match.groups ? (match.groups[name] ?? "") : token;
      // Two digits when that group exists; otherwise one, and the second digit as typed.
      const two = Number(what);
      if (what.length === 2 && two >= 1 && two <= groups) return match[two] ?? "";
      const one = Number(what[0]);
      if (one >= 1 && one <= groups) return (match[one] ?? "") + what.slice(1);
      return token;
    },
  );
}

/**
 * What replaces the match at [start, end) of the searched text: the template filled from the match,
 * read again in its line with the same expression. Null when it isn't a match there any more.
 */
function regexReplacement(
  text: string,
  start: number,
  end: number,
  pattern: RegExp,
  template: string,
): string | null {
  const { start: lineStart, end: lineEnd } = lineAround(text, start, end);
  const line = text.slice(lineStart, lineEnd);
  const sticky = new RegExp(pattern.source, pattern.flags.replace("g", "") + "y");
  sticky.lastIndex = start - lineStart;
  const match = sticky.exec(line);
  if (!match || match.index + match[0].length !== end - lineStart) return null;
  return expandReplacement(template, match, line);
}

/** Puts `text` in place of [from, to), in the formatting of the first character it replaces. */
export function replaceRange(tr: Transaction, from: number, to: number, text: string) {
  if (!text) {
    tr.delete(from, to);
    return;
  }
  const node = tr.doc.nodeAt(from);
  const marks = node?.isText ? node.marks : tr.doc.resolve(from).marks();
  tr.replaceWith(from, to, tr.doc.type.schema.text(text, marks));
}

/** The expression to fill the replacement from: null for plain text, false when there's none to use. */
function patternFor(editor: Editor): RegExp | null | false {
  const { query, options } = findStateOf(editor.state);
  if (!options.regex) return null;
  const pattern = findPattern(query, options);
  return pattern instanceof RegExp ? pattern : false;
}

/** Sends the replacing transaction as its own undo step, and ends that step after it. */
export function dispatchAlone(editor: Editor, tr: Transaction) {
  editor.view.dispatch(closeHistory(tr));
  editor.view.dispatch(closeHistory(editor.state.tr));
}

/** Replaces the current match and makes the next one current. False when there was nothing to replace. */
export function replaceCurrent(editor: Editor, template: string): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { state } = editor;
  const match = currentMatch(state);
  const pattern = patternFor(editor);
  if (!match || pattern === false) return false;
  let text = template;
  if (pattern) {
    const index = textIndex(state.doc);
    const start = toTextOffset(index, match.from);
    const end = toTextOffset(index, match.to);
    if (start === null || end === null) return false;
    const filled = regexReplacement(index.text, start, end, pattern, template);
    if (filled === null) return false;
    text = filled;
  }
  const tr = state.tr;
  replaceRange(tr, match.from, match.to, text);
  tr.setMeta(findKey, { after: match.from + text.length } satisfies FindAction);
  dispatchAlone(editor, tr);
  return true;
}

/** Replaces every match, as one undo step: how many were replaced, and whether more remain (the cap, or time ran out). */
export function replaceAll(editor: Editor, template: string): { replaced: number; more: boolean } {
  const none = { replaced: 0, more: false };
  if (editor.isDestroyed || !editor.isEditable) return none;
  const { state } = editor;
  const { query, options } = findStateOf(state);
  const pattern = patternFor(editor);
  if (!query || pattern === false) return none;
  const index = textIndex(state.doc);
  const found = searchText(index.text, query, options, undefined, REPLACE_ALL_BUDGET_MS);
  if ("error" in found) return none;
  const { matches } = found;
  const tr = state.tr;
  let replaced = 0;
  // From the last match back, so each replacement leaves the places of those before it alone.
  for (let i = matches.length - 1; i >= 0; i--) {
    const { from, to } = matches[i]!;
    const range = toDocRange(index, from, to);
    const text = pattern ? regexReplacement(index.text, from, to, pattern, template) : template;
    if (!range || text === null) continue;
    replaceRange(tr, range.from, range.to, text);
    replaced++;
  }
  // Nobody read each paragraph it went through: what Spector wrote there is still to be read.
  if (replaced) dispatchAlone(editor, marksAsTheyAre(tr));
  return { replaced, more: found.cut };
}
