import type { AiRecord } from "@spector/core";
import { draftBlanks, markupToDoc } from "@spector/core/agreements";
import { describe, expect, it } from "vitest";
import { BrainError, type StructuredModel } from "../../providers/types";
import type { RawFills } from "../blanks";
import { AGREEMENT_FILL_PROMPT_VERSION, agreementFillLayers, fillAgreement } from "./fill";

const PROPOSAL: AiRecord = { kind: "agreement", title: "Fee proposal", of: "Matter 2026-0001 Bellhaven", href: "/agreements/1", text: "The retainer is $6,000. Work begins January 11, 2027." };
const DRAFT = markupToDoc("{{Client.Name}} pays a retainer of {{Fee.Retainer}}, and work starts on [NEEDED: the start date].\n\nSigned: [[signature:client]]");
const { blanks } = draftBlanks(DRAFT, { "Client.Name": "Bellhaven" }, { client: "Marcus Hale" });
const context = { firmId: "f", memberId: "m", matterId: null };
const input = { title: 'Letter "A" in $\'', blanks, records: [PROPOSAL], today: "Tuesday, December 29, 2026", context };

function answering(reply: RawFills | Error) {
  const asked: Parameters<StructuredModel["generate"]>[0][] = [];
  const model = { generate: async (ask: (typeof asked)[number]) => (asked.push(ask), reply instanceof Error ? Promise.reject(reply) : { data: reply }) } as unknown as StructuredModel;
  return { model, asked };
}

describe("filling in a draft agreement from the client's records", () => {
  it("gives the blanks and the records, and keeps what the records say", async () => {
    const { model, asked } = answering({ fills: [{ blank: 1, record: 3, says: "$6,000", kind: "amount" }, { blank: 2, record: 3, says: "January 12, 2027", kind: "date" }] });
    // A day the record doesn't have is no answer.
    expect(await fillAgreement(input, model)).toEqual([[{ text: "$6,000", from: { kind: "agreement", title: "Fee proposal", of: PROPOSAL.of, href: "/agreements/1" }, also: [] }], []]);
    const [{ user, context: logged, system }] = asked as [(typeof asked)[number]];
    const text = (user as { text: string }[]).map((b) => b.text).join("\n");
    expect(text).toContain('<record n="3" kind="agreement" title="Fee proposal"');
    expect(text).toContain('<blanks of="Letter &quot;A&quot; in $\'">\n<blank n="1" asks="Retainer"><at>Bellhaven pays a retainer of <here/>');
    // The place to sign isn't one, and isn't sent.
    expect(text).not.toMatch(/signature|Marcus Hale/i);
    expect(logged).toEqual({ ...context, purpose: "agreements_fill" });
    expect(JSON.stringify(system)).toContain(`(prompt v${AGREEMENT_FILL_PROMPT_VERSION})`);
  });

  it("asks nothing when there's nothing to fill, or nothing to fill it from", async () => {
    const { model, asked } = answering({ fills: [] });
    expect(await fillAgreement({ ...input, records: [] }, model)).toEqual([[], []]);
    expect(await fillAgreement({ ...input, blanks: [] }, model)).toEqual([]);
    expect(asked).toHaveLength(0);
  });

  it("is null when it was refused, and lets any other failure through", async () => {
    expect(await fillAgreement(input, answering(new BrainError("no", "refusal")).model)).toBeNull();
    await expect(fillAgreement(input, answering(new BrainError("no", "spend_cap")).model)).rejects.toMatchObject({ code: "spend_cap" });
  });

  it("tells it what is never its to fill, and that another agreement's terms aren't this one's", () => {
    const text = JSON.stringify(agreementFillLayers());
    expect(text).toContain("A signature, initials, or the day somebody signs is never yours to give.");
    expect(text).toContain("What an earlier agreement or an invoice charged for other work is not what this one charges");
  });
});
