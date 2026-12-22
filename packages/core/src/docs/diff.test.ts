import { describe, expect, it } from "vitest";
import { diffCounts, diffTexts, type DiffPart } from "./diff";

/** The parts as "=same", "+added", "-removed". */
const show = (parts: DiffPart[]) =>
  parts.map((p) => `${p.kind === "same" ? "=" : p.kind === "added" ? "+" : "-"}${p.text}`);

/** Each side, put back together from the parts. */
const sides = (parts: DiffPart[]) => ({
  before: parts
    .filter((p) => p.kind !== "added")
    .map((p) => p.text)
    .join(""),
  after: parts
    .filter((p) => p.kind !== "removed")
    .map((p) => p.text)
    .join(""),
});

describe("diffTexts", () => {
  it("is one part when nothing changed", () => {
    expect(diffTexts("The Tenant shall pay rent.", "The Tenant shall pay rent.")).toEqual([
      { kind: "same", text: "The Tenant shall pay rent." },
    ]);
    expect(diffTexts("", "")).toEqual([]);
  });

  it("finds a line's last word unchanged when words are added after it", () => {
    expect(
      show(
        diffTexts(
          "The Tenant shall pay rent monthly.",
          "The Tenant shall pay rent monthly. Rent is due on the first.",
        ),
      ),
    ).toEqual(["=The Tenant shall pay rent monthly.", "+ Rent is due on the first."]);
    expect(show(diffTexts("Rent is due.", "Late. Rent is due."))).toEqual([
      "+Late. ",
      "=Rent is due.",
    ]);
  });

  it("marks the words changed in a line, a removal before the addition that replaced it", () => {
    expect(
      show(
        diffTexts(
          "The Tenant shall pay rent monthly.",
          "The Tenant shall pay rent quarterly in advance.",
        ),
      ),
    ).toEqual(["=The Tenant shall pay rent ", "-monthly.", "+quarterly in advance."]);
    expect(show(diffTexts("Pay the rent.", "Pay all the rent."))).toEqual([
      "=Pay ",
      "+all ",
      "=the rent.",
    ]);
  });

  it("keeps lines that didn't change whole, and finds a line added or removed between them", () => {
    const before = "1. Term\nThe term is one year.\n2. Rent\nRent is due monthly.";
    const after =
      "1. Term\nThe term is one year.\nIt renews unless ended.\n2. Rent\nRent is due monthly.";
    expect(show(diffTexts(before, after))).toEqual([
      "=1. Term\nThe term is one year.\n",
      "+It renews unless ended.\n",
      "=2. Rent\nRent is due monthly.",
    ]);
    expect(show(diffTexts(after, before))).toEqual([
      "=1. Term\nThe term is one year.\n",
      "-It renews unless ended.\n",
      "=2. Rent\nRent is due monthly.",
    ]);
  });

  it("gives each side back exactly, for text added to or taken from either end", () => {
    for (const [a, b] of [
      ["", "All new."],
      ["All gone.", ""],
      ["Start.", "Start.\nMore."],
      ["Start.\nMore.", "More."],
      ["a b c\nd e f\ng h i", "a x c\nd e f\ng h y z"],
    ] as const) {
      expect(sides(diffTexts(a, b))).toEqual({ before: a, after: b });
    }
  });

  it("stays quick on a long document with a few edits, and shows a run too big to match whole", () => {
    const para = (k: number) => `Section ${k}. The parties agree to clause ${k} as written.`;
    const before = Array.from({ length: 20_000 }, (_, k) => para(k)).join("\n");
    const after = before.replace(para(10_000), "Section 10000. The parties strike this clause.");
    const startedAt = performance.now();
    const parts = diffTexts(before, after);
    expect(performance.now() - startedAt).toBeLessThan(2_000);
    expect(diffCounts(parts)).toEqual({ added: 3, removed: 6 });
    expect(show(parts).filter((p) => !p.startsWith("="))).toEqual([
      "-agree to clause 10000 as written.",
      "+strike this clause.",
    ]);
    expect(sides(parts)).toEqual({ before, after });

    // Two texts with nothing in common past millions of pairs: removed, then added, whole.
    const left = Array.from({ length: 3_000 }, (_, k) => `left ${k}`).join("\n");
    const right = Array.from({ length: 3_000 }, (_, k) => `right ${k}`).join("\n");
    const whole = diffTexts(left, right);
    expect(whole.map((p) => p.kind)).toEqual(["removed", "added"]);
    expect(sides(whole)).toEqual({ before: left, after: right });
  });
});
