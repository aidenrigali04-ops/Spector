import { beforeEach, describe, expect, it, vi } from "vitest";

const runAgreementAction = vi.fn();
vi.mock("@/server/agreements/run", () => ({ runAgreementAction: (...a: unknown[]) => runAgreementAction(...a) }));
const getDocumentOn = vi.fn();
vi.mock("@/server/docs/queries", () => ({ getDocumentOn: (...a: unknown[]) => getDocumentOn(...a) }));
const saveDocumentText = vi.fn();
vi.mock("@/server/docs/save", () => ({ saveDocumentText: (...a: unknown[]) => saveDocumentText(...a) }));
/** The member's draft in the channel, as the drafts table holds it. */
let draft: string | null = null;
/** When what a card made was last changed; null once it's gone. */
let changedAt: string | null = "then";
vi.mock("@/server/sql", () => ({
  asViewer: (fn: (q: unknown, v: unknown) => unknown) => fn({}, { id: "u1", name: "Dana" }),
  rows: async (_q: unknown, text: string) => (text.includes("updated_at") ? (changedAt === null ? [] : [{ at: changedAt }]) : draft === null ? [] : [{ text: draft }]),
}));
const saveDraft = vi.fn();
vi.mock("@/server/messages/actions", () => ({ saveDraft: (...a: unknown[]) => saveDraft(...a) }));
const openDirect = vi.fn(async (_people: string[]): Promise<{ ok: true; data: string } | { ok: false; error: string }> => ({ ok: true, data: "66666666-6666-4666-8666-666666666666" }));
vi.mock("@/server/messages/people-actions", () => ({ openDirect: (...a: [string[]]) => openDirect(...a) }));
vi.mock("@/server/viewer", () => ({ getViewer: async () => ({ id: "u1", name: "Dana Ortiz", firm: { timezone: "America/New_York" } }) }));
const saveProperty = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({ saveProperty: (...a: unknown[]) => saveProperty(...a) }));
const [createTask, deleteTask, createEvent, deleteEvent, saveTimeEntry, deleteTimeEntry] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({ createTask: (...a: unknown[]) => createTask(...a), deleteTask: (...a: unknown[]) => deleteTask(...a) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ createEvent: (...a: unknown[]) => createEvent(...a), deleteEvent: (...a: unknown[]) => deleteEvent(...a) }));
vi.mock("@/app/(paper)/(app)/invoices/time/actions", () => ({ saveTimeEntry: (...a: unknown[]) => saveTimeEntry(...a), deleteTimeEntry: (...a: unknown[]) => deleteTimeEntry(...a) }));
const { confirmAgreementChange, confirmDocumentEdit, confirmFieldChange, confirmMessageDraft, confirmNew, undoNew } = await import("./change-actions");

const DOC = "22222222-2222-4222-8222-222222222222";
const AGR = "33333333-3333-4333-8333-333333333333";
const NEW = "77777777-7777-4777-8777-777777777777";
const MADE = { id: NEW, as: "then" };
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
  for (const fn of [createTask, deleteTask, createEvent, deleteEvent, saveTimeEntry, deleteTimeEntry]) fn.mockReset().mockResolvedValue({ ok: true, id: NEW });
  draft = null;
  changedAt = "then";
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

describe("taking an agreement change back from chat", () => {
  const AGR = "55555555-5555-4555-8555-555555555555";
  const base = { kind: "change_agreement", agreementId: AGR, title: "NDA" };

  it("puts back the title, the value (only while it still reads as set) and the words; never a passage added or words taken out", async () => {
    runAgreementAction.mockResolvedValue({ ok: true, data: {} });
    await confirmAgreementChange({ ...base, change: { action: "rename", title: "Mutual NDA" } }, true);
    expect(runAgreementAction).toHaveBeenLastCalledWith("rename_agreement", { agreement_id: AGR, title: "NDA" }, "chat");
    await confirmAgreementChange({ ...base, change: { action: "set_variable", key: "client_name", value: "Ridgeway Holdings", was: null } }, true);
    expect(runAgreementAction).toHaveBeenLastCalledWith("set_agreement_variables", { agreement_id: AGR, values: { client_name: "" }, expected: { client_name: "Ridgeway Holdings" } }, "chat");
    await confirmAgreementChange({ ...base, change: { action: "replace_text", find: "on time", replace: "within 30 days" } }, true);
    expect(runAgreementAction).toHaveBeenLastCalledWith("replace_agreement_text", { agreement_id: AGR, find: "within 30 days", replace: "on time" }, "chat");
    runAgreementAction.mockClear();
    expect(await confirmAgreementChange({ ...base, change: { action: "replace_text", find: "on time", replace: "" } }, true)).toMatchObject({ ok: false });
    expect(await confirmAgreementChange({ ...base, change: { action: "add_text", markup: "Notices go by email.", after: null } }, true)).toMatchObject({ ok: false });
    expect(runAgreementAction).not.toHaveBeenCalled();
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

  it("opens the direct message with the colleague on the yes, and saves the draft there", async () => {
    const direct = { kind: "draft_message", channelId: null, to: "77777777-7777-4777-8777-777777777777", title: "Marcus Hale", text: "The draft is ready." };
    expect(await confirmMessageDraft(direct)).toEqual({ ok: true, href: `/messages/${CHANNEL}` });
    expect(openDirect).toHaveBeenLastCalledWith([direct.to]);
    expect(draft).toBe("The draft is ready.");
    expect(await confirmMessageDraft(direct, true)).toEqual({ ok: true, href: `/messages/${CHANNEL}` });
    expect(draft).toBeNull();
    openDirect.mockResolvedValueOnce({ ok: false, error: "no" });
    expect(await confirmMessageDraft(direct)).toMatchObject({ ok: false });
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

describe("making something new from a card", () => {
  const [CLIENT, MATTER, SAM] = ["44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555", "88888888-8888-4888-8888-888888888888"];
  const onMatter = { clientId: CLIENT, matterId: MATTER, name: "Harbor lease" };
  const onClient = { clientId: CLIENT, matterId: null, name: "Harbor Supply" };
  const task = { kind: "add_task", title: "Send the receipts", on: onMatter, assignee: { id: SAM, name: "Sam" }, day: "2027-03-03", time: null, remind: false, notes: "" };
  const event = { kind: "add_event", title: "Closing", on: onMatter, type: "meeting", day: "2027-03-03", time: { from: "14:00", to: "15:00" }, notes: "" };
  const time = { kind: "log_time", title: "Drafting the letter", on: onMatter, day: "2026-12-29", minutes: 72 };
  const agreement = { kind: "start_agreement", title: "Engagement letter", on: onMatter, template: { id: AGR, name: "Engagement letter" } };

  it("makes a task on the matter, or on the client where there's none, due at the end of the firm's day", async () => {
    expect(await confirmNew(task)).toEqual({ ok: true, href: `/matters/${MATTER}`, made: MADE });
    expect(createTask).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Send the receipts", assigneeId: SAM, target: { object: "matter", id: MATTER } }));
    const { dueAt } = createTask.mock.calls[0]![0] as { dueAt: string };
    expect(new Date(dueAt).toLocaleDateString("en-CA", { timeZone: "America/New_York" })).toBe("2027-03-03");
    expect(await confirmNew({ ...task, on: onClient, day: null })).toEqual({ ok: true, href: `/clients/${CLIENT}`, made: MADE });
    expect(createTask).toHaveBeenLastCalledWith(expect.objectContaining({ dueAt: null, target: { object: "client", id: CLIENT } }));
  });

  it("makes a task due at its time with its reminder, and reminds of none without a day", async () => {
    await confirmNew({ ...task, time: "15:00", remind: true });
    expect(createTask).toHaveBeenLastCalledWith(expect.objectContaining({ dueAt: "2027-03-03T20:00:00.000Z", reminder: "at_due" }));
    await confirmNew({ ...task, day: null, remind: true });
    expect(createTask).toHaveBeenLastCalledWith(expect.objectContaining({ dueAt: null, reminder: "none" }));
  });

  it("leaves what somebody has changed since, and what it was never told it made", async () => {
    changedAt = "later";
    for (const kind of ["add_task", "add_event", "log_time", "start_agreement"] as const) expect(await undoNew(kind, MADE)).toMatchObject({ ok: false, message: expect.stringContaining("has been changed since") });
    expect(await undoNew("add_task", { id: "", as: "" })).toMatchObject({ ok: false });
    expect(await undoNew("toString" as "add_task", MADE)).toMatchObject({ ok: false });
    for (const fn of [deleteTask, deleteEvent, deleteTimeEntry, runAgreementAction]) expect(fn).not.toHaveBeenCalled();
  });

  it("puts an event at its time on the firm's clock, or all day, and never without a day", async () => {
    expect(await confirmNew(event)).toEqual({ ok: true, href: `/calendar/event/${NEW}`, made: MADE });
    expect(createEvent).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "meeting", allDay: false, matterId: MATTER, timeZone: "America/New_York" }));
    const { startsAt } = createEvent.mock.calls[0]![0] as { startsAt: string };
    expect(new Date(startsAt).toISOString()).toBe("2027-03-03T19:00:00.000Z");
    await confirmNew({ ...event, on: onClient, time: null });
    expect(createEvent).toHaveBeenLastCalledWith(expect.objectContaining({ allDay: true, startDate: "2027-03-03", endDate: "2027-03-04", clientId: CLIENT }));
    createEvent.mockClear();
    expect(await confirmNew({ ...event, day: null })).toEqual({ ok: false, message: "Choose the day." });
    expect(createEvent).not.toHaveBeenCalled();
  });

  it("logs time only on a matter and only once it's said how long", async () => {
    expect(await confirmNew(time)).toEqual({ ok: true, href: "/invoices/time?week=2026-12-29", made: MADE });
    expect(saveTimeEntry).toHaveBeenLastCalledWith(null, null, expect.objectContaining({ matterId: MATTER, workDate: "2026-12-29", minutes: 72, narrative: "Drafting the letter" }));
    saveTimeEntry.mockClear();
    expect(await confirmNew({ ...time, minutes: null })).toEqual({ ok: false, message: "Say how long it took." });
    expect(await confirmNew({ ...time, on: onClient })).toMatchObject({ ok: false });
    expect(saveTimeEntry).not.toHaveBeenCalled();
  });

  it("starts an agreement through the agreements' own action, from the template or blank", async () => {
    runAgreementAction.mockResolvedValue({ ok: true, data: { agreement_id: NEW } });
    expect(await confirmNew(agreement)).toEqual({ ok: true, href: `/agreements/${NEW}`, made: MADE });
    expect(runAgreementAction).toHaveBeenLastCalledWith("create_agreement", { template_id: AGR, client_id: CLIENT, matter_id: MATTER, title: "Engagement letter" }, "chat");
    await confirmNew({ ...agreement, template: null });
    expect(runAgreementAction).toHaveBeenLastCalledWith("create_agreement", expect.objectContaining({ template_id: null }), "chat");
  });

  it("passes on a refusal, and makes nothing of a malformed card or of a change to what's there", async () => {
    createTask.mockResolvedValue({ ok: false, message: "You can't add tasks here." });
    expect(await confirmNew(task)).toEqual({ ok: false, message: "You can't add tasks here." });
    createTask.mockClear();
    for (const bad of [{ ...task, day: "March 3" }, { ...task, assignee: { id: "sam", name: "Sam" } }, null, edit]) expect(await confirmNew(bad)).toMatchObject({ ok: false });
    for (const fn of [createTask, createEvent, saveTimeEntry, runAgreementAction]) expect(fn).not.toHaveBeenCalled();
  });

  it("takes back each through its own product's delete", async () => {
    runAgreementAction.mockResolvedValue({ ok: true, data: {} });
    for (const [kind, fn] of [["add_task", deleteTask], ["add_event", deleteEvent], ["log_time", deleteTimeEntry]] as const) {
      expect(await undoNew(kind, MADE)).toEqual({ ok: true });
      expect(fn).toHaveBeenLastCalledWith(NEW);
    }
    expect(await undoNew("start_agreement", MADE)).toEqual({ ok: true });
    expect(runAgreementAction).toHaveBeenLastCalledWith("delete_agreement", { agreement_id: NEW }, "chat");
    deleteTimeEntry.mockResolvedValue({ ok: false, message: "It's on an invoice." });
    expect(await undoNew("log_time", MADE)).toEqual({ ok: false, message: "It's on an invoice." });
  });
});
