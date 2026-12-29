import type { DocJSON } from "../docs/build";
import { writtenContent, type WrittenBlock } from "../docs/write";
import { feeRowsOf, feeTableLines, fillFeeRows, FEE_TABLE } from "./fee-table";
import type { PMDoc, PMNode } from "./markup";
import { readableBody } from "./readable";
import { liveParts, type LiveWords } from "./stand-ins";
import type { VariableValues } from "./variables";

/*
 * New text for an agreement (AI in Agreements, part 2): Spector's as an agreement's own blocks, and a library clause's
 * as the lines it's read and shown as.
 */

const isBlock = (n: PMNode) => n.type === "paragraph" || n.type === "heading";

/** A clause line by line, as it reads in this agreement: each value filled in, and a signer's field as what it is. */
export function clauseLines(doc: PMDoc, values: VariableValues, roles: Readonly<Record<string, string>> = {}): WrittenBlock[] {
  const words = (n: PMNode): string => (n.type === "hardBreak" ? " " : (n.text ?? (typeof n.attrs?.label === "string" ? n.attrs.label : (n.content ?? []).map(words).join(""))));
  const out: WrittenBlock[] = [];
  const say = (kind: WrittenBlock["kind"], n: PMNode) => {
    const text = words(n).replace(/\s+/g, " ").trim();
    if (text) out.push({ kind, text });
  };
  const read = (n: PMNode): void => {
    if (n.type === "heading") return say("heading", n);
    if (n.type === FEE_TABLE) return void out.push(...feeTableLines(fillFeeRows(feeRowsOf(n), values)).map((text): WrittenBlock => ({ kind: "paragraph", text })));
    if (n.type === "bulletList" || n.type === "orderedList") {
      for (const item of n.content ?? []) {
        const [first, ...rest] = item.content ?? [];
        if (first && isBlock(first)) say(n.type === "bulletList" ? "bullet" : "numbered", first);
        rest.forEach(read);
      }
      return;
    }
    if (isBlock(n)) return say("paragraph", n);
    (n.content ?? []).forEach(read);
  };
  readableBody(doc, values, roles).content.forEach(read);
  return out;
}

/** The last heading before block `index` that isn't the title says how new ones look; the title is the only heading of its level. */
export function headingLevelAt(doc: PMDoc, index: number): number {
  const last = doc.content.slice(0, index).findLast((n, i) => n.type === "heading" && (i > 0 || Number(n.attrs?.level) > 1));
  return Math.min(Math.max(Number(last?.attrs?.level ?? 2), 2), 3);
}

/** Spector's new text as an agreement's blocks, with the words that are a variable as that variable. */
export function writtenNodes(blocks: readonly WrittenBlock[], level: number, live: readonly LiveWords[] = []): PMNode[] {
  const read = (n: PMNode): PMNode[] => {
    if (n.type === "text") return liveParts(n.text ?? "", live).map((part) => (typeof part === "string" ? { ...n, text: part } : { type: "agreementVariable", attrs: { key: part.key } }));
    return [n.content ? { ...n, content: n.content.flatMap(read) } : n];
  };
  return (writtenContent(blocks, { level, scheme: null }) as (DocJSON & PMNode)[]).flatMap(read);
}
