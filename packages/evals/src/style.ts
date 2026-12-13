/**
 * The owner's answer style, checked in code (brain phase 1, `conversation.style_violations`): no dash, bullet
 * or asterisk at the start of a line, no em or en dash, no markdown heading, no bold, no emoji or icons, and
 * never "good law". Numbered steps, lead-ins ending in a colon and one item per line are allowed.
 */
export type StyleRule = "line_marker" | "em_or_en_dash" | "heading" | "good_law" | "bold" | "emoji";

export interface StyleViolation {
  rule: StyleRule;
  /** The text that broke the rule. */
  text: string;
}

const RULES: readonly [StyleRule, RegExp][] = [
  ["line_marker", /^[ \t]*[-*+•‣◦▪●–—][ \t]/gm],
  ["em_or_en_dash", /[–—]/g],
  ["heading", /^[ \t]{0,3}#{1,6}[ \t]/gm],
  ["good_law", /\bgood law\b/gi],
  ["bold", /\*\*[^*\n]+\*\*|\b__[^_\n]+__\b/g],
  // Emoji and pictographs used as icons; ©, ® and ™ are marks of trade, not icons.
  ["emoji", /(?![©®™])\p{Extended_Pictographic}/gu],
];

/** Every style violation in `text`, rule by rule. A line-start en or em dash counts as a marker and as a dash. */
export function findStyleViolations(text: string): StyleViolation[] {
  return RULES.flatMap(([rule, re]) => [...text.matchAll(re)].map((m) => ({ rule, text: rule === "line_marker" ? m[0].trim() : m[0] })));
}
