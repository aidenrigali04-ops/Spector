import { beforeEach, describe, expect, it, vi } from "vitest";

const runAgreementAction = vi.fn();
vi.mock("@/server/agreements/run", () => ({ runAgreementAction: (...a: unknown[]) => runAgreementAction(...a) }));
const getDocumentOn = vi.fn();
vi.mock("@/server/docs/queries", () => ({ getDocumentOn: (...a: unknown[]) => getDocumentOn(...a) }));
const saveDocumentText = vi.fn();
vi.mock("@/server/docs/save", () => ({ saveDocumentText: (...a: unknown[]) => saveDocumentText(...a) }));
/** The member's draft in the channel, as the drafts table holds it. */
let draft: string | null = null;
vi.mock("@/server/sql", () => ({
  asViewer: (fn: (q: unknown, v: unknown) => unknown) => fn({}, { id: "u1", name: "Dana" }),
  rows: async () => (draft === null ? [] : [{ text: draft }]),
}));
const saveDraft = vi.fn();
vi.mock("@/server/messages/actions", () => ({ saveDraft: (...a: unknown[]) => saveDraft(...a) }));
vi.mock("@/server/viewer", () => ({ getViewer: async () => ({ id: "u1", name: "Dana Ortiz" }) }));
const saveProperty = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({ saveProperty: (...a: unknown[]) => saveProperty(...a) }));
const { confirmAgreementChange, confirmDocumentEdit, confirmFieldChange, confirmMessageDraft } = await import("./change-actions");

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
  saveProperty.mockReset();
  draft = null;
  // The real save keeps the text, or forgets the draft when it is empty.
  saveDraft.mockReset().mockImplementation(async (_channel: string, typed: { text: string }) => void (draft = typed.text || null));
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

describe("confirming a field change from chat", () => {
  const CLIENT = "44444444-4444-4444-8444-444444444444";
  const change = { kind: "set_field", object: "client", recordId: CLIENT, title: "Bellhaven Marine", property: "phone", label: "Phone", was: "415-555-0100", value: "415-555-0199" };

  it("saves the new value only while the field holds what the card showed, and Undo puts the old one back the same way", async () => {
    saveProperty.mockResolvedValue({ ok: true, value: "x" });
    expect(await confirmFieldChange(change)).toEqual({ ok: true, href: `/clients/${CLIENT}` });
    expect(saveProperty).toHaveBeenLastCalledWith({ object: "client", id: CLIENT, property: "phone", expected: "415-555-0100", value: "415-555-0199" });
    await confirmFieldChange(change, true);
    expect(saveProperty).toHaveBeenLastCalledWith({ object: "client", id: CLIENT, property: "phone", expected: "415-555-0199", value: "415-555-0100" });
    expect(await confirmFieldChange({ ...change, object: "matter" })).toEqual({ ok: true, href: `/matters/${CLIENT}` });
  });

  it("says the field changed since it was read, passes on a refusal, and saves nothing for a malformed change", async () => {
    saveProperty.mockResolvedValueOnce({ ok: false, reason: "changed", value: "1", by: "Priya", at: null });
    expect(await confirmFieldChange(change)).toEqual({ ok: false, message: "Phone was changed by Priya since Spector read it. Open the record to see it." });
    saveProperty.mockResolvedValueOnce({ ok: false, reason: "invalid", message: "Keep the phone number under 40 characters." });
    expect(await confirmFieldChange(change)).toEqual({ ok: false, message: "Keep the phone number under 40 characters." });
    saveProperty.mockClear();
    expect(await confirmFieldChange({ ...change, object: "person" })).toMatchObject({ ok: false });
    expect(await confirmFieldChange({ ...change, value: "" })).toMatchObject({ ok: false });
    expect(saveProperty).not.toHaveBeenCalled();
  });
});

describe("confirming a message draft from chat", () => {
  const CHANNEL = "66666666-6666-4666-8666-666666666666";
  const message = { kind: "draft_message", channelId: CHANNEL, title: "Bellhaven Marine", text: "The lease is signed." };

  it("saves the text as the member's draft, with no one mentioned, and Undo removes it", async () => {
    expect(await confirmMessageDraft(message)).toEqual({ ok: true, href: `/messages/${CHANNEL}` });
    expect(saveDraft).toHaveBeenLastCalledWith(CHANNEL, { text: "The lease is signed.", mentions: [] });
    expect(draft).toBe("The lease is signed.");
    expect(await confirmMessageDraft(message, true)).toEqual({ ok: true, href: `/messages/${CHANNEL}` });
    expect(draft).toBeNull();
  });

  it("never replaces a draft the member already has there, and never removes one they have edited", async () => {
    draft = "Mine, half written";
    expect(await confirmMessageDraft(message)).toEqual({ ok: false, message: "You already have an unsent draft in that channel. Send or clear it first." });
    expect(await confirmMessageDraft(message, true)).toMatchObject({ ok: false });
    expect(saveDraft).not.toHaveBeenCalled();
    expect(draft).toBe("Mine, half written");
  });

  it("says so when the save was refused, and saves nothing for a malformed draft", async () => {
    saveDraft.mockImplementation(async () => undefined);
    expect(await confirmMessageDraft(message)).toEqual({ ok: false, message: "Couldn't save the draft. That channel may not be open to you." });
    saveDraft.mockClear();
    expect(await confirmMessageDraft({ ...message, text: " " })).toMatchObject({ ok: false });
    expect(saveDraft).not.toHaveBeenCalled();
  });
});
