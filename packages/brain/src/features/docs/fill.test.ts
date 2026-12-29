import type { AiRecord } from "@spector/core";
import { describe, expect, it } from "vitest";
import { BrainError, type StructuredModel } from "../../providers/types";
import type { RawFills } from "../blanks";
import { DOC_FILL_PROMPT_VERSION, docFillLayers, fillBlanks } from "./fill";

const LETTER: AiRecord = { kind: "agreement", title: "Engagement letter", of: "Matter 2026-0001 Bellhaven", href: "/agreements/1", text: "Our work is billed at $450 per hour." };
const BLANKS = [
  { asks: "Hourly rate", places: [{ before: "We bill ", after: " an hour." }] },
  { asks: "Opposing counsel", places: [{ before: "cc: ", after: "" }] },
];
const context = { firmId: "f", memberId: "m", matterId: null };
const input = { title: 'Fee "letter" in $\'', blanks: BLANKS, records: [LETTER], today: "Tuesday, December 29, 2026", context };

function answering(reply: RawFills | Error) {
  const asked: Parameters<StructuredModel["generate"]>[0][] = [];
  const model = { generate: async (ask: (typeof asked)[number]) => (asked.push(ask), reply instanceof Error ? Promise.reject(reply) : { data: reply }) } as unknown as StructuredModel;
  return { model, asked };
}

describe("filling a document's blanks from the records", () => {
  it("gives the blanks and the records, and not the document, and keeps what the records say", async () => {
    const { model, asked } = answering({ fills: [{ blank: 1, record: 3, says: "$450 per hour", kind: "amount" }] });
    expect(await fillBlanks(input, model)).toEqual([[{ text: "$450 per hour", from: { kind: "agreement", title: "Engagement letter", of: LETTER.of, href: "/agreements/1" }, also: [] }], []]);
    const [{ user, context: logged, system }] = asked as [(typeof asked)[number]];
    const text = (user as { text: string }[]).map((b) => b.text).join("\n");
    expect(text).toContain('<record n="3" kind="agreement" title="Engagement letter"');
    expect(text).toContain('<blanks of="Fee &quot;letter&quot; in $\'">\n<blank n="1" asks="Hourly rate"><at>We bill <here/> an hour.</at></blank>');
    expect(logged).toEqual({ ...context, purpose: "docs_fill" });
    expect(JSON.stringify(system)).toContain(`(prompt v${DOC_FILL_PROMPT_VERSION})`);
  });

  it("asks nothing when there's nothing to fill, or nothing to fill it from", async () => {
    const { model, asked } = answering({ fills: [] });
    expect(await fillBlanks({ ...input, records: [] }, model)).toEqual([[], []]);
    expect(await fillBlanks({ ...input, blanks: [] }, model)).toEqual([]);
    expect(asked).toHaveLength(0);
  });

  it("is null when it was refused, and lets any other failure through", async () => {
    expect(await fillBlanks(input, answering(new BrainError("no", "refusal")).model)).toBeNull();
    await expect(fillBlanks(input, answering(new BrainError("no", "spend_cap")).model)).rejects.toMatchObject({ code: "spend_cap" });
  });

  it("tells it what is never its to fill, and to give both when records differ", () => {
    const text = JSON.stringify(docFillLayers());
    expect(text).toContain("A signature, initials, or the day somebody signs is never yours to give.");
    expect(text).toContain("When two records give the blank two different values, give both");
  });
});
