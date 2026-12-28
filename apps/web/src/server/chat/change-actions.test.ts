import { beforeEach, describe, expect, it, vi } from "vitest";

const runAgreementAction = vi.fn();
vi.mock("@/server/agreements/run", () => ({ runAgreementAction: (...a: unknown[]) => runAgreementAction(...a) }));
const getDocumentOn = vi.fn();
vi.mock("@/server/docs/queries", () => ({ getDocumentOn: (...a: unknown[]) => getDocumentOn(...a) }));
const saveDocumentText = vi.fn();
vi.mock("@/server/docs/save", () => ({ saveDocumentText: (...a: unknown[]) => saveDocumentText(...a) }));
vi.mock("@/server/sql", () => ({ asViewer: (fn: (q: unknown, v: unknown) => unknown) => fn({}, { id: "u1", name: "Dana" }) }));
vi.mock("@/server/viewer", () => ({ getViewer: async () => ({ id: "u1", name: "Dana Ortiz" }) }));
const { confirmAgreementChange, confirmDocumentEdit } = await import("./change-actions");

const DOC = "22222222-2222-4222-8222-222222222222";
const AGR = "33333333-3333-4333-8333-333333333333";
const edit = { kind: "edit_document", documentId: DOC, title: "Letter", find: "within 30 days", replace: "within 45 days" };
const doc = (over: Record<string, unknown> = {}) => ({
  id: DOC,
  title: "Letter",
  content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Fees are due within 30 days." }] }] },
  revision: 4,
  removed: false,
  role: "editor",
  ...over,
});

beforeEach(() => {
  runAgreementAction.mockReset();
  getDocumentOn.mockReset();
  saveDocumentText.mockReset();
});

describe("confirming a document edit from chat", () => {
  it("saves the edit as the member's suggestion on the revision it read: old words struck, new words inserted", async () => {
    getDocumentOn.mockResolvedValue(doc());
    saveDocumentText.mockResolvedValue({ revision: 5 });
    expect(await confirmDocumentEdit(edit)).toEqual({ ok: true, href: `/docs/${DOC}` });
    const [id, body, by] = saveDocumentText.mock.calls[0]!;
    expect(id).toBe(DOC);
    expect(by).toEqual({ userId: "u1" });
    expect(body.revision).toBe(4);
    const nodes = body.content.content[0].content as { text: string; marks?: { type: string; attrs: { by: string; name: string } }[] }[];
    const struck = nodes.find((n) => n.marks?.some((m) => m.type === "deletion"))!;
    const added = nodes.find((n) => n.marks?.some((m) => m.type === "insertion"))!;
    expect(struck.text).toBe("within 30 days");
    expect(added.text).toBe("within 45 days");
    expect(added.marks![0]!.attrs).toMatchObject({ by: "u1", name: "Dana Ortiz" });
    // Nothing is changed outright: the words that were there are all still there.
    expect(nodes.filter((n) => !n.marks?.some((m) => m.type === "insertion")).map((n) => n.text).join("")).toBe("Fees are due within 30 days.");
  });

  it("saves nothing when the document is gone, read-only to the member, or no longer holds the words", async () => {
    getDocumentOn.mockResolvedValueOnce(null);
    expect(await confirmDocumentEdit(edit)).toMatchObject({ ok: false });
    getDocumentOn.mockResolvedValueOnce(doc({ role: "commenter" }));
    expect(await confirmDocumentEdit(edit)).toMatchObject({ ok: false });
    getDocumentOn.mockResolvedValueOnce(doc({ content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Fees are due on receipt." }] }] } }));
    expect(await confirmDocumentEdit(edit)).toMatchObject({ ok: false });
    expect(await confirmDocumentEdit({ ...edit, kind: "move_event" })).toMatchObject({ ok: false });
    expect(saveDocumentText).not.toHaveBeenCalled();
  });

  it("says who is editing when the document is locked, and that it changed when the save is stale", async () => {
    getDocumentOn.mockResolvedValue(doc());
    saveDocumentText.mockResolvedValueOnce({ locked: { holder_name: "Priya" } });
    expect(await confirmDocumentEdit(edit)).toEqual({ ok: false, message: "Priya is editing this document. Try again when they're done." });
    saveDocumentText.mockResolvedValueOnce({ stale: { revision: 6 } });
    expect(await confirmDocumentEdit(edit)).toEqual({ ok: false, message: "The document just changed. Try again." });
  });
});

describe("confirming an agreement change from chat", () => {
  const base = { kind: "change_agreement", agreementId: AGR, title: "Ridgeway NDA" };

  it("runs the agreement's own action for each kind of change, as chat", async () => {
    runAgreementAction.mockResolvedValue({ ok: true, data: {} });
    expect(await confirmAgreementChange({ ...base, change: { action: "rename", title: "Mutual NDA" } })).toEqual({ ok: true, href: `/agreements/${AGR}` });
    expect(runAgreementAction).toHaveBeenLastCalledWith("rename_agreement", { agreement_id: AGR, title: "Mutual NDA" }, "chat");
    await confirmAgreementChange({ ...base, change: { action: "set_variable", key: "client_name", value: "Ridgeway Holdings", was: "Ridgeway" } });
    expect(runAgreementAction).toHaveBeenLastCalledWith("set_agreement_variables", { agreement_id: AGR, values: { client_name: "Ridgeway Holdings" } }, "chat");
    await confirmAgreementChange({ ...base, change: { action: "add_text", markup: "Notices go by email.", after: null } });
    expect(runAgreementAction).toHaveBeenLastCalledWith("add_agreement_text", { agreement_id: AGR, markup: "Notices go by email." }, "chat");
    await confirmAgreementChange({ ...base, change: { action: "add_text", markup: "Notices go by email.", after: "Term: two years." } });
    expect(runAgreementAction).toHaveBeenLastCalledWith("add_agreement_text", { agreement_id: AGR, markup: "Notices go by email.", after: "Term: two years." }, "chat");
  });

  it("passes on why the agreement refused, and runs nothing for a malformed change", async () => {
    runAgreementAction.mockResolvedValue({ ok: false, error: "not_draft", message: "Only a draft can be changed." });
    expect(await confirmAgreementChange({ ...base, change: { action: "rename", title: "Mutual NDA" } })).toEqual({ ok: false, message: "Only a draft can be changed." });
    runAgreementAction.mockClear();
    expect(await confirmAgreementChange({ ...base, change: { action: "send" } })).toMatchObject({ ok: false });
    expect(runAgreementAction).not.toHaveBeenCalled();
  });
});
