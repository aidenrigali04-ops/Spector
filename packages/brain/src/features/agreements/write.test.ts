import { clauseLines, markupToDoc, readableBody, standInsOf } from "@spector/core/agreements";
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { beforeEach, describe, expect, it } from "vitest";
import { userText, type StructuredModel, type StructuredRequest } from "../../providers/types";
import { AGREEMENT_WRITE_PROMPT_VERSION, agreementsFixtureModel, agreementWriteSystemLayers, writeInAgreement, type AgreementWriteInput, type OfferedClause, type RawAgreementWriting } from "../index";

/* A clause for a draft agreement: the library's own named and never retyped, new text checked like any other, and nothing a signer gives. */

const BODY = markupToDoc("# Engagement letter\n\n## Fees\n\nThe Firm bills {{Client.Name}} monthly at {{Fee.HourlyRate}}.\n\nSigned: [[signature:client]]");
const letter = readableBody(BODY, { "Client.Name": "Tidewell" }) as DocJSON;
const offered = (id: string, title: string, markup: string, by: OfferedClause["by"] = "firm"): OfferedClause => ({ id, title, by, lines: clauseLines(markupToDoc(markup), {}), stands: standInsOf(markupToDoc(markup), {}) });
const FILE = offered("c-file", "Keeping your file", "## Your file\n\nWe keep our file for seven years.");
const DISPUTES = offered("c-disputes", "Fee disputes go to arbitration", "## Fee disputes\n\nEither of us may go to <the bar's> program.", "starter");

const asked: StructuredRequest<unknown>[] = [];
beforeEach(() => void (asked.length = 0));
const answering = (raw: Partial<RawAgreementWriting>): StructuredModel => ({
  generate: async (req) => {
    asked.push(req);
    return { data: req.schema.parse({ can: true, why: "", blocks: [], clause: 0, exact: false, ...raw }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const input = (over: Partial<AgreementWriteInput> = {}): AgreementWriteInput => ({ title: "Engagement letter", passages: passagesOf(letter), stands: standInsOf(BODY, { "Client.Name": "Tidewell" }), client: "Tidewell", request: "How long we keep the file", after: 2, clauses: [FILE, DISPUTES], ...over });
const says = (text: string) => [{ kind: "paragraph" as const, text, from: [] }];
const turn = () => userText(asked.at(-1)!.user);

describe("a clause for a draft agreement", () => {
  it("is asked for with the library's clauses by number, whose each is, and where it goes", async () => {
    await writeInAgreement(input(), answering({ clause: 1, exact: true }));
    expect(asked[0]!.context?.purpose).toBe("agreements_write");
    expect(turn()).toContain('<clause n="1" title="Keeping your file" by="firm">Your file\nWe keep our file for seven years.</clause>');
    expect(turn()).toContain('<clause n="2" title="Fee disputes go to arbitration" by="starter">');
    expect(turn()).toContain('<place after="2"/>');
    expect(turn()).toContain("<client>Tidewell</client>");
    expect(JSON.stringify(agreementWriteSystemLayers())).toContain(AGREEMENT_WRITE_PROMPT_VERSION);
  });

  it("is the library's own, only named, with what was asked for and it doesn't say", async () => {
    const named = { id: "c-file", title: "Keeping your file", starter: false };
    expect(await writeInAgreement(input(), answering({ clause: 1, exact: true }))).toEqual({ status: "clause", clause: named, lacks: [] });
    // Whatever else came back with it isn't used.
    expect(await writeInAgreement(input({ request: "Keep the file for ten years" }), answering({ clause: 1, exact: true, blocks: says("We keep it for ten years.") }))).toEqual({ status: "clause", clause: named, lacks: ["ten"] });
  });

  it("is written text when the clause named wasn't offered, or when nothing was", async () => {
    const got = await writeInAgreement(input(), answering({ clause: 9, exact: true, blocks: says("We keep our file.") }));
    expect(got).toMatchObject({ status: "written", blocks: [{ text: "We keep our file." }] });
    expect(got).not.toHaveProperty("basedOn");
    for (const clause of [9, 0, -1, 1.5]) expect(await writeInAgreement(input(), answering({ clause, exact: true }))).toEqual({ status: "unusable" });
    expect(await writeInAgreement(input({ clauses: undefined }), answering({ clause: 1, exact: true }))).toEqual({ status: "unusable" });
    expect(turn()).not.toContain("<library>");
  });

  it("starts from the firm's own where the terms differ: what that says isn't something to check, and what nothing says is", async () => {
    const got = await writeInAgreement(input({ request: "Keep the file for ten years" }), answering({ clause: 1, blocks: says("We keep our file for ten years, not seven, and tell you 30 days before we destroy it.") }));
    expect(got).toMatchObject({ status: "written", basedOn: { id: "c-file", title: "Keeping your file", starter: false }, unsure: ["30"] });
  });

  it("changes what came back as text of its own, whatever clause it was", async () => {
    const redo = { draft: FILE.lines, change: "Make it ten years" };
    const got = await writeInAgreement(input({ redo }), answering({ clause: 1, exact: true, blocks: says("We keep our file for ten years.") }));
    expect(got).toMatchObject({ status: "written", unsure: [] });
    expect(got).not.toHaveProperty("basedOn");
    expect(turn()).toContain('<block kind="paragraph">We keep our file for seven years.</block>');
  });

  it("counts what the clause it started from says as said, however often it's changed, and still not what an earlier draft said", async () => {
    const redo = { draft: FILE.lines, change: "Shorter" };
    const got = await writeInAgreement(input({ redo, startedFrom: FILE }), answering({ blocks: says("We keep the file seven years.") }));
    expect(got).toMatchObject({ status: "written", unsure: [], basedOn: { id: "c-file", title: "Keeping your file" } });
    const later = { draft: [{ kind: "paragraph" as const, text: "We keep the file seven years, then wait 30 days." }], earlier: ["Shorter"], change: "More formal" };
    expect(await writeInAgreement(input({ redo: later, startedFrom: FILE }), answering({ blocks: says("The Firm keeps the file seven years, then waits 30 days.") }))).toMatchObject({ unsure: ["30"] });
    // With no clause it came from, there's nothing to have said it.
    expect(await writeInAgreement(input({ redo }), answering({ blocks: says("We keep the file seven years.") }))).toMatchObject({ unsure: ["seven"] });
  });

  it("puts an empty variable in as itself and leaves a signer's field out, written from a clause and changed after", async () => {
    const ours = offered("c-rate", "Our rates", "## Rates\n\n{{Client.Name}} pays {{Fee.PartnerRate}} for seven months. [[initials:client]]");
    const back = "[Client name] pays [partner rate] for ten months. [Initials, for Client to fill in]";
    const rule = { needed: ["Client name", "Partner rate"], live: [{ reads: "[Client name]", key: "Client.Name" }, { reads: "[Partner rate]", key: "Fee.PartnerRate" }], leftOut: ["Initials for Client"], unsure: [] };
    const first = await writeInAgreement(input({ request: "Our rates, for ten months", clauses: [ours] }), answering({ clause: 1, blocks: [...says(back), ...says("[Initials, for Client to fill in]")] }));
    expect(first).toMatchObject({ status: "written", ...rule, blocks: [{ kind: "paragraph", text: "[Client name] pays [Partner rate] for ten months." }] });
    const redo = { draft: ours.lines, change: "Make it ten months" };
    expect(await writeInAgreement(input({ redo, startedFrom: ours }), answering({ blocks: says(back) }))).toMatchObject({ status: "written", ...rule });
    // The agreement's own, copied from its text, with no clause at all.
    const own = await writeInAgreement(input({ clauses: [] }), answering({ blocks: says("Work is billed at [Hourly rate]. [Signature, for Client to fill in]") }));
    expect(own).toMatchObject({ needed: ["Hourly rate"], live: [{ reads: "[Hourly rate]", key: "Fee.HourlyRate" }], blocks: [{ text: "Work is billed at [Hourly rate]." }] });
    expect(own).not.toHaveProperty("leftOut");
  });

  it("never writes a line to sign on, or a signature", async () => {
    for (const text of ["By: ________________", "/s/ Jordan Pike", "Client: ____ Date: ____"])
      expect(await writeInAgreement(input(), answering({ blocks: [...says("Agreed."), ...says(text)] }))).toMatchObject({ status: "declined", why: expect.stringContaining("Fields tab") });
  });

  it("leaves out the clauses that don't fit, the likeliest kept, and says when one is cut", async () => {
    const long = Array.from({ length: 20 }, (_, i) => offered(`c${i}`, `Clause ${i}`, "Words of it. ".repeat(400)));
    await writeInAgreement(input({ clauses: long }), answering({ blocks: says("Text.") }));
    expect(turn()).toContain('title="Clause 0" by="firm" cut="yes"');
    expect(turn()).not.toContain('title="Clause 12"');
    // One that wasn't shown can't be named.
    expect(await writeInAgreement(input({ clauses: long }), answering({ clause: 15, exact: true }))).toEqual({ status: "unusable" });
  });

  it("says when it can't, when it's refused, and when the agreement is too long to read", async () => {
    expect(await writeInAgreement(input(), answering({ can: false, why: "That's a question." }))).toEqual({ status: "declined", why: "That's a question." });
    expect(await writeInAgreement(input({ passages: [{ ...passagesOf(letter)[0]!, text: "x".repeat(2_000_000), runs: [{ text: "x".repeat(2_000_000) }] }] }), answering({}))).toEqual({ status: "too_long" });
  });

  it("is answered by the recordings on a local copy: the library's where it's offered, else one written", async () => {
    const model = agreementsFixtureModel();
    const ask = { request: "What happens if we disagree about our fees" };
    expect(await writeInAgreement(input(ask), model)).toMatchObject({ status: "clause", clause: { id: "c-disputes" } });
    expect(await writeInAgreement(input({ ...ask, clauses: undefined }), model)).toMatchObject({ status: "written", unsure: [] });
    expect(await writeInAgreement(input({ request: "Keep our file for ten years" }), model)).toMatchObject({ status: "written", basedOn: { id: "c-file", title: "Keeping your file", starter: false }, unsure: [] });
    expect(await writeInAgreement(input({ request: "Add a signature block" }), model)).toMatchObject({ status: "declined" });
  });
});
