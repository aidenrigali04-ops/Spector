/**
 * An answer's text as plain lines (owner, 2026-12-07: "no extra dashes and icons. answers should be clear, and
 * understandable"). Answers are shown as written, not rendered as markdown, so markdown a model still writes
 * would show as stray symbols: a bullet's dash or asterisk, a heading's hashes, bold's asterisks, a rule line.
 * Those go; every word stays. Numbered steps keep their numbers, and nothing inside a line changes but bold
 * markers, so a citation's text (which the status marks look up by its words) is never touched.
 */
const BULLET = /^[ \t]*(?:[-*+•‣◦▪●]|–|—)[ \t]+/;
const HEADING = /^[ \t]*#{1,6}[ \t]+/;
const RULE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const BOLD = /(\*\*|__)(?=\S)([\s\S]*?\S)\1/g;

export function plainAnswerText(text: string): string {
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    if (RULE.test(line)) continue;
    lines.push(line.replace(HEADING, "").replace(BULLET, "").replace(BOLD, "$2"));
  }
  return lines.join("\n");
}
