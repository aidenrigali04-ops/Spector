import { describe, expect, it } from "vitest";
import { expandReplacement } from "./find-replace";

/* A replacement's $1, $<name>, $& and $$ are filled as JavaScript's own replace fills them. */

describe("expandReplacement", () => {
  const cases: [pattern: string, line: string, template: string][] = [
    ["(\\d+) days", "within 30 days of notice", "$1 business days"],
    ["(\\d+) days", "within 30 days of notice", "$$1 costs $$"],
    ["(?<count>\\d+) (?<unit>days)", "within 30 days", "$<unit>: $<count>, $<none>."],
    ["(a)(b)", "xaby", "[$&] [$0] [$01] [$2$1] [$3] [$10] [$`|$'] [$<a>] [$]"],
    ["(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)", "abcdefghijk", "$11 $10 $1 $12"],
    ["cure", "cure it", "remedy"],
  ];

  it.each(cases)("fills /%s/ in %j as replace does with %j", (pattern, line, template) => {
    const re = new RegExp(pattern, "u");
    const match = re.exec(line)!;
    const filled = expandReplacement(template, match, line);
    const replaced =
      line.slice(0, match.index) + filled + line.slice(match.index + match[0].length);
    expect(replaced).toBe(line.replace(re, template));
  });
});
