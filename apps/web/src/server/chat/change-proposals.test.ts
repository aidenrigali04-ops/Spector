import type { StructuredModel } from "@spector/brain";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const searchEvents = vi.fn();
vi.mock("@/server/calendar/search", () => ({ searchEvents: (...a: unknown[]) => searchEvents(...a) }));
const calendarPreferences = vi.fn();
vi.mock("@/server/calendar/preferences", () => ({ calendarPreferences: () => calendarPreferences() }));
const runAgreementAction = vi.fn();
vi.mock("@/server/agreements/run", () => ({ runAgreementAction: (...a: unknown[]) => runAgreementAction(...a) }));
const listRecentDocumentsOn = vi.fn();
const getDocumentOn = vi.fn();
vi.mock("@/server/docs/queries", () => ({
  listRecentDocumentsOn: (...a: unknown[]) => listRecentDocumentsOn(...a),
  getDocumentOn: (...a: unknown[]) => getDocumentOn(...a),
}));
const listClients = vi.fn();
const listMatters = vi.fn();
const clientFacets = vi.fn();
const getMatterRecord = vi.fn();
vi.mock("@/server/crm/clients", () => ({ listClients: (...a: unknown[]) => listClients(...a), clientFacets: () => clientFacets() }));
vi.mock("@/server/crm/matter-record", () => ({ getMatterRecord: (...a: unknown[]) => getMatterRecord(...a) }));
vi.mock("@/server/crm/matters", () => ({ listMatters: (...a: unknown[]) => listMatters(...a) }));
const sqlRows = vi.fn();
vi.mock("@/server/sql", () => ({
  asViewer: (fn: (q: unknown, v: unknown) => unknown) => fn({}, { id: "u1", name: "Dana", firm: { id: "f1", timezone: "America/Los_Angeles" } }),
  rows: (...a: unknown[]) => sqlRows(...a),
  row: async () => null,
}));
vi.mock("@/server/crm/members", () => ({ firmMembers: async () => [{ id: "12121212-1212-4121-8121-121212121212", name: "Dana Whitfield", email: null, role: "owner" }] }));
const { changeNote, asksToCancel, cancelOf, asksForNew, asksForNewAgreement, asksToMessage, asksToSetField, asksToEditAgreement, asksToEditDocument, asksToMove, findingWords, moveOf, movableEvents, namingWords, proposedChanges } = await import("./change-proposals");
type Allowed = import("./change-proposals").Allowed;

const ID = "11111111-1111-4111-8111-111111111111";
const event = (over: Record<string, unknown> = {}) => ({
  id: ID,
  kind: "meeting",
  title: "Call with Tim Reyes",
  allDay: false,
  startsAt: "2026-12-29T19:00:00.000Z",
  endsAt: "2026-12-29T19:30:00.000Z",
  startDate: null,
  endDate: null,
  location: null,
  client: null,
  matter: null,
  organizer: { id: "o", name: "Dana" },
  seriesId: null,
  occurrence: null,
  repeats: null,
  done: false,
  private: false,
  review: null,
  ...over,
});
const found = (upcoming: unknown[]) => ({ upcoming, past: [], more: { upcoming: false, past: false } });
const model = (moves: unknown[], calls = { n: 0 }): StructuredModel =>
  ({ generate: async () => (calls.n++, { data: { moves } }) }) as unknown as StructuredModel;
const NOW = new Date("2026-12-28T15:00:00Z");
const everything: Allowed = async (found) => [...found];

beforeEach(() => {
  searchEvents.mockReset();
  calendarPreferences.mockReset().mockRejectedValue(new Error("no preferences"));
  runAgreementAction.mockReset();
  listRecentDocumentsOn.mockReset();
  getDocumentOn.mockReset();
  sqlRows.mockReset().mockResolvedValue([]);
  listClients.mockReset().mockResolvedValue({ rows: [], total: 0, page: 1 });
  listMatters.mockReset().mockResolvedValue({ rows: [], total: 0, page: 1 });
  clientFacets.mockReset().mockResolvedValue({ attorneys: [], practices: [] });
  getMatterRecord.mockReset().mockResolvedValue(null);
});

describe("a change asked for in chat", () => {
  it("knows a question that asks for a move from one that does not", () => {
    for (const q of ["reschedule my meeting with tim", "Move the Bellhaven call to Friday", "push lunch to 2", "can we postpone the deposition prep", "change the time of my call"]) expect(asksToMove(q)).toBe(true);
    for (const q of ["what is on my calendar", "summarize the removal statute", "who is Tim Reyes?"]) expect(asksToMove(q)).toBe(false);
    // Asked without a moving verb (owner, 2026-12-30: every way of asking has to reach a card).
    for (const q of [
      "Can we do the Tim call Friday instead",
      "Make my 3 pm with Bellhaven 4 pm",
      "Change my call with Marcus Hale to Friday at 2 pm",
      "Switch the Hale deposition prep to Monday at 10",
      "The Hale call needs to be Friday at 2 now",
      "Put the Bellhaven meeting on Jan 4 at 9:30",
      "Hale call -> Friday 2pm",
      "Start the Ridgeway closing an hour later",
      "Pull forward the mediation to tomorrow morning",
    ])
      expect(asksToMove(q), q).toBe(true);
    // A question about the calendar, and a new event, are not a move.
    for (const q of ["When is my call with Hale on Friday?", "Do I have a meeting on Friday?", "What meetings do I have tomorrow?", "Schedule a call with Hale Friday at 2 pm", "Set up a meeting with Bellhaven on Monday at 10", "Make a note that Friday is a holiday"]) expect(asksToMove(q), q).toBe(false);
  });

  it("looks events up by the words that could name one", () => {
    expect(findingWords("Reschedule my meeting with Tim to Friday at 3pm")).toEqual(["tim"]);
    expect(findingWords("move the Bellhaven lunch to next week")).toEqual(["bellhaven", "lunch"]);
  });

  it("offers no deadline, and nothing whose times or place in its series are unknown, the ones its words find first", async () => {
    searchEvents.mockImplementation(async (s: { q: string; calendar: string | null }) =>
      s.q === "tim"
        ? found([event(), event({ id: "2", kind: "deadline" }), event({ id: "3", allDay: true, startsAt: null, endsAt: null }), event({ id: "4", seriesId: "s" }), event({ id: "5", repeats: "Weekly" })])
        : found([event(), event({ id: "6", title: "Lunch" })]),
    );
    const got = await movableEvents("move my call with tim");
    expect(got.map((g) => [g.event.id, g.found])).toEqual([[ID, 'matches "tim"'], ["6", "on your calendar"]]);
    expect(searchEvents).toHaveBeenLastCalledWith(expect.objectContaining({ calendar: "me", q: "" }));
  });

  it("turns a day and time on the firm's clocks into instants, keeping the event's length", () => {
    const e = event() as Parameters<typeof moveOf>[0];
    expect(moveOf(e, { date: "2027-01-01", time: "15:00", endTime: null }, "America/New_York")).toEqual({
      kind: "move_event",
      eventId: ID,
      title: "Call with Tim Reyes",
      from: { startsAt: "2026-12-29T19:00:00.000Z", endsAt: "2026-12-29T19:30:00.000Z" },
      to: { startsAt: "2027-01-01T20:00:00.000Z", endsAt: "2027-01-01T20:30:00.000Z" },
    });
    expect(moveOf(e, { date: "2027-01-01", time: "15:00", endTime: "16:15" }, "America/New_York")?.to).toMatchObject({ endsAt: "2027-01-01T21:15:00.000Z" });
    // The same time as now is no change.
    expect(moveOf(e, { date: "2026-12-29", time: "14:00", endTime: null }, "America/New_York")).toBeNull();
  });

  it("moves an all-day event by the day, keeping how many days it runs", () => {
    const e = event({ allDay: true, startsAt: null, endsAt: null, startDate: "2027-01-07", endDate: "2027-01-09" }) as Parameters<typeof moveOf>[0];
    expect(moveOf(e, { date: "2027-01-14", time: "00:00", endTime: null }, "America/New_York")).toEqual({
      kind: "move_event",
      eventId: ID,
      title: "Call with Tim Reyes",
      from: { startDate: "2027-01-07", endDate: "2027-01-09" },
      to: { startDate: "2027-01-14", endDate: "2027-01-16" },
    });
    expect(moveOf(e, { date: "2027-01-07", time: "00:00", endTime: null }, "America/New_York")).toBeNull();
  });

  it("moves one time of a repeating event, and says which", async () => {
    const weekly = event({ seriesId: ID, repeats: "Weekly on Tuesday", occurrence: "2026-12-29T19:00:00.000Z" });
    expect(moveOf(weekly as Parameters<typeof moveOf>[0], { date: "2026-12-29", time: "16:00", endTime: null }, "America/New_York")).toMatchObject({ at: "2026-12-29T19:00:00.000Z", repeats: "Weekly on Tuesday", to: { startsAt: "2026-12-29T21:00:00.000Z" } });
    // It is offered to the model at its next time, as one that repeats; an all-day one by its days.
    searchEvents.mockResolvedValue(found([weekly, event({ id: "7", allDay: true, startsAt: null, endsAt: null, startDate: "2027-01-07", endDate: "2027-01-08" })]));
    expect((await movableEvents("move the call")).map((g) => g.event.id)).toEqual([ID, "7"]);
  });

  it("proposes the move the model names, of an event that was found", async () => {
    searchEvents.mockResolvedValue(found([event()]));
    const got = await proposedChanges("reschedule my call with tim to friday at 3", "America/New_York", model([{ id: ID, date: "2027-01-01", time: "15:00", endTime: "" }]), everything, NOW);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: "move_event", to: { startsAt: "2027-01-01T20:00:00.000Z" } });
  });

  it("reads a time on the member's own clock when they set one, not the firm's", async () => {
    searchEvents.mockResolvedValue(found([event()]));
    calendarPreferences.mockResolvedValue({ timeZone: "America/Los_Angeles" });
    const got = await proposedChanges("reschedule my call with tim to friday at 3", "America/New_York", model([{ id: ID, date: "2027-01-01", time: "15:00", endTime: "" }]), everything, NOW);
    expect(got[0]).toMatchObject({ kind: "move_event", to: { startsAt: "2027-01-01T23:00:00.000Z" } });
  });

  it("looks nothing up and calls no model unless a move is asked for, and calls no model when no event is found", async () => {
    const calls = { n: 0 };
    expect(await proposedChanges("what is on my calendar", null, model([], calls), everything, NOW)).toEqual([]);
    expect(searchEvents).not.toHaveBeenCalled();
    searchEvents.mockResolvedValue(found([]));
    expect(await proposedChanges("move my call with tim", null, model([], calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });

  it("proposes nothing when the search or the model fails", async () => {
    searchEvents.mockRejectedValue(new Error("down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await proposedChanges("move my call with tim", null, model([]), everything, NOW)).toEqual([]);
    searchEvents.mockResolvedValue(found([event()]));
    const failing = { generate: async () => Promise.reject(new Error("model")) } as unknown as StructuredModel;
    expect(await proposedChanges("move my call with tim", null, failing, everything, NOW)).toEqual([]);
    quiet.mockRestore();
  });
});

const DOC = "22222222-2222-4222-8222-222222222222";
const AGR = "33333333-3333-4333-8333-333333333333";
const doc = (over: Record<string, unknown> = {}) => ({
  id: DOC,
  title: "Bellhaven engagement letter",
  content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Fees are due within 30 days. Fees are final." }] }] },
  revision: 4,
  removed: false,
  role: "editor",
  ...over,
});
const replies = (data: Record<string, unknown>, calls = { n: 0 }): StructuredModel =>
  ({ generate: async () => (calls.n++, { data: { moves: [], edits: [], changes: [], ...data } }) }) as unknown as StructuredModel;

describe("an event cancelled from chat", () => {
  const cancelling = (cancels: unknown[], moves: unknown[] = [], calls = { n: 0 }): StructuredModel =>
    ({ generate: async () => (calls.n++, { data: { cancels, moves } }) }) as unknown as StructuredModel;

  it("knows a request to cancel however it is put, and not a question or another kind of request", () => {
    for (const q of [
      "cancel a meeting for me",
      "Cancel my meeting with Tim",
      "can you cancel the Bellhaven call tomorrow",
      "please call off the deposition prep",
      "I need to cancel Friday's hearing prep session",
      "delete the lunch with Hale",
      "remove my 3 pm call with Tim",
      "take the Tim call off my calendar",
      "get rid of tomorrow's check-in",
      "scrap the intake call",
      "drop the Bellhaven meeting",
      "the call with Tim isn't happening",
      "we no longer need the mediation session on Friday",
      "the Bellhaven meeting is not happening anymore",
      "I can't attend; cancel the consult",
      "Is it possible to cancel my call with Tim?",
      "clear my calendar tomorrow",
      "cancelling the standup today",
    ])
      expect(asksToCancel(q), q).toBe(true);
    for (const q of ["Is the Tim call cancelled?", "What meetings were cancelled this week?", "How do I cancel a meeting?", "move my call with tim to friday", "summarize the removal statute", "cancel the Bellhaven engagement letter", "When is my call with Hale?"])
      expect(asksToCancel(q), q).toBe(false);
    // A cancellation is a change, with its note, and is not something new to make.
    expect(changeNote("cancel a meeting for me")?.is).toContain("cancel a calendar event");
    expect(asksForNew("take the Tim call off my calendar")).toBe(false);
    expect(findingWords("Cancel my meeting with Tim")).toEqual(["tim"]);
  });

  it("offers the event the finder names, as it is on the calendar, one time only of a repeating one", async () => {
    searchEvents.mockResolvedValue(found([event(), event({ id: "22222222-2222-4222-8222-222222222222", title: "Standup", seriesId: "s", occurrence: "2026-12-29T15:00:00Z", repeats: "Weekly on Tuesday" })]));
    const got = await proposedChanges("cancel my call with tim and the standup", "America/New_York", cancelling([{ id: ID }, { id: "22222222-2222-4222-8222-222222222222" }, { id: "nope" }]), everything, NOW);
    expect(got).toEqual([
      { kind: "cancel_event", eventId: ID, title: "Call with Tim Reyes", when: { startsAt: "2026-12-29T19:00:00.000Z", endsAt: "2026-12-29T19:30:00.000Z" } },
      { kind: "cancel_event", eventId: "22222222-2222-4222-8222-222222222222", title: "Standup", when: { startsAt: "2026-12-29T19:00:00.000Z", endsAt: "2026-12-29T19:30:00.000Z" }, at: "2026-12-29T15:00:00Z", repeats: "Weekly on Tuesday" },
    ]);
    const allDay = event({ allDay: true, startsAt: null, endsAt: null, startDate: "2027-01-07", endDate: "2027-01-09" }) as Parameters<typeof cancelOf>[0];
    expect(cancelOf(allDay)).toMatchObject({ when: { startDate: "2027-01-07", endDate: "2027-01-09" } });
  });

  it("calls no model without a request to cancel or an event, and offers a moved event as a move only", async () => {
    const calls = { n: 0 };
    searchEvents.mockResolvedValue(found([]));
    expect(await proposedChanges("cancel my call with tim", null, cancelling([{ id: ID }], [], calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
    searchEvents.mockResolvedValue(found([event()]));
    const both = await proposedChanges("cancel my call with tim and reschedule it for friday at 3", "America/New_York", cancelling([{ id: ID }], [{ id: ID, date: "2027-01-01", time: "15:00", endTime: "" }]), everything, NOW);
    expect(both.map((p) => p.kind)).toEqual(["move_event"]);
    // A client who declined AI use: nothing of theirs reaches the model, and nothing is offered.
    expect(await proposedChanges("cancel my call with tim", null, cancelling([{ id: ID }], [], calls), async () => [], NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });
});

describe("a change to a document's words, asked for in chat", () => {
  it("is looked for only when a change to a text is asked for, by the words that name it", () => {
    expect(asksToEditDocument("change 30 days to 45 days in the Bellhaven letter")).toBe(true);
    expect(asksToEditDocument("what does the Bellhaven letter say")).toBe(false);
    expect(asksToEditAgreement("rename the Ridgeway NDA")).toBe(true);
    expect(asksToEditAgreement("change the Bellhaven letter")).toBe(false);
    for (const q of ['Swap "thirty days" for "sixty days" in the Pier memo', 'In the Pier file, change "thirty days" to "sixty days"', "Reword the second paragraph of the Bellhaven proposal", "Cut the last sentence from the Ridgeway affidavit", "The Bellhaven notice should say 45 days", "Take out the arbitration paragraph in the Pier lease"]) expect(asksToEditDocument(q), q).toBe(true);
    for (const q of ["Retitle the Ridgeway MSA to Master services agreement 2027", "Put the fee at $450 in Bellhaven's retention letter of engagement", "Call the Bellhaven lease Pier 9 lease"]) expect(asksToEditAgreement(q), q).toBe(true);
    for (const q of ["Summarize the Pier lease", "Who signed the Ridgeway NDA?"]) expect(asksToEditDocument(q), q).toBe(false);
    expect(namingWords("change 30 days to 45 days in the Bellhaven letter")).toContain("bellhaven");
    expect(namingWords("change the Bellhaven letter")).not.toContain("letter");
  });

  it("proposes an edit of words the document holds once, in a document the member may edit", async () => {
    listRecentDocumentsOn.mockResolvedValue({ docs: [{ id: DOC }] });
    getDocumentOn.mockResolvedValue(doc());
    const got = await proposedChanges("change 30 days to 45 days in the Bellhaven letter", null, replies({ edits: [{ id: DOC, find: "within 30 days", replace: "within 45 days" }] }), everything, NOW);
    expect(got).toEqual([{ kind: "edit_document", documentId: DOC, title: "Bellhaven engagement letter", find: "within 30 days", replace: "within 45 days" }]);
  });

  it("proposes a word changed everywhere as one edit with its places counted, and as an ordinary edit when it stands once", async () => {
    const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
    listRecentDocumentsOn.mockResolvedValue({ docs: [{ id: DOC }] });
    getDocumentOn.mockResolvedValue(doc({ content: { type: "doc", content: [para("The Client pays the Client's costs within 30 days."), para("The Client may end this on notice. Clients are not named.")] } }));
    const ask = (edit: object) => proposedChanges("call the Client the Customer everywhere in the Bellhaven letter", null, replies({ edits: [{ id: DOC, everywhere: true, ...edit }] }), everything, NOW);
    const card = { kind: "edit_document", documentId: DOC, title: "Bellhaven engagement letter" };
    expect(await ask({ find: "Client", replace: "Customer" })).toEqual([{ ...card, find: "Client", replace: "Customer", everywhere: true, places: 3 }]);
    expect(await ask({ find: "within 30 days", replace: "within 45 days" })).toEqual([{ ...card, find: "within 30 days", replace: "within 45 days" }]);
    expect(await ask({ find: "Client", replace: "Client" })).toEqual([]);
  });

  it("proposes one edit over several paragraphs, each paragraph's words held once, and none when a line isn't there or they don't pair up", async () => {
    const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
    listRecentDocumentsOn.mockResolvedValue({ docs: [{ id: DOC }] });
    getDocumentOn.mockResolvedValue(doc({ content: { type: "doc", content: [para("The Client pays within 30 days."), para("Costs are billed monthly."), para("The Client may end this on notice.")] } }));
    const both = { id: DOC, find: "The Client pays\nThe Client may", replace: "The Customer pays\nThe Customer may" };
    expect(await proposedChanges("call the Client the Customer in the Bellhaven letter", null, replies({ edits: [both] }), everything, NOW)).toEqual([
      { kind: "edit_document", documentId: DOC, title: "Bellhaven engagement letter", find: both.find, replace: both.replace },
    ]);
    for (const bad of [{ ...both, find: "The Client pays\nThe Client must" }, { ...both, replace: "The Customer pays" }, { id: DOC, find: "The Client\nCosts", replace: "The Customer\nFees" }])
      expect(await proposedChanges("call the Client the Customer in the Bellhaven letter", null, replies({ edits: [bad] }), everything, NOW)).toEqual([]);
  });

  it("edits the document attached to the message, read by its id, and looks for no other", async () => {
    listRecentDocumentsOn.mockClear();
    getDocumentOn.mockClear();
    getDocumentOn.mockResolvedValue(doc());
    const model = replies({ edits: [{ id: DOC, find: "within 30 days", replace: "within 45 days" }] });
    const got = await proposedChanges("In the document, 30 days becomes 45 days", null, model, everything, NOW, [DOC, DOC]);
    expect(got).toEqual([{ kind: "edit_document", documentId: DOC, title: "Bellhaven engagement letter", find: "within 30 days", replace: "within 45 days" }]);
    expect(listRecentDocumentsOn).not.toHaveBeenCalled();
    expect(getDocumentOn).toHaveBeenCalledTimes(1);
    for (const q of ["Lengthen the notice period in the Pier memo", "In the Pier letter the term becomes five years", "Extend the deadline in the Bellhaven notice", "Raise the cap in the Ridgeway proposal"]) expect(asksToEditDocument(q), q).toBe(true);
  });

  it("drops an edit whose words are in the document twice or not at all", async () => {
    listRecentDocumentsOn.mockResolvedValue({ docs: [{ id: DOC }] });
    getDocumentOn.mockResolvedValue(doc());
    const edits = [
      { id: DOC, find: "Fees", replace: "Costs" },
      { id: DOC, find: "within 60 days", replace: "within 45 days" },
    ];
    expect(await proposedChanges("change the fees in the Bellhaven letter", null, replies({ edits }), everything, NOW)).toEqual([]);
  });

  it("calls no model for a document the member can only read, or one that was removed", async () => {
    const calls = { n: 0 };
    listRecentDocumentsOn.mockResolvedValue({ docs: [{ id: DOC }] });
    getDocumentOn.mockResolvedValueOnce(doc({ role: "viewer" }));
    expect(await proposedChanges("change the Bellhaven letter to say 45 days", null, replies({}, calls), everything, NOW)).toEqual([]);
    getDocumentOn.mockResolvedValueOnce(doc({ removed: true }));
    expect(await proposedChanges("change the Bellhaven letter to say 45 days", null, replies({}, calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });
});

describe("a change to a draft agreement, asked for in chat", () => {
  const detail = (over: Record<string, unknown> = {}) => ({ id: AGR, title: "Ridgeway NDA", status: "draft", body_text: "The parties agree.\nTerm: two years.", variables: { client_name: "Ridgeway" }, ...over });
  const agreements = (d: unknown) =>
    runAgreementAction.mockImplementation(async (name: string) =>
      name === "list_agreements" ? { ok: true, data: { agreements: [{ id: AGR }] } } : name === "get_agreement" ? { ok: true, data: d } : { ok: false, error: "x", message: "no" },
    );

  it("proposes a rename and a variable with what it holds now, and changes nothing", async () => {
    agreements(detail());
    listRecentDocumentsOn.mockResolvedValue({ docs: [] });
    const changes = [
      { id: AGR, action: "rename", title: "Ridgeway mutual NDA", key: "", value: "", markup: "", after: "" },
      { id: AGR, action: "set_variable", title: "", key: "client_name", value: "Ridgeway Holdings", markup: "", after: "" },
    ];
    const got = await proposedChanges("rename the Ridgeway NDA and set the client name to Ridgeway Holdings", null, replies({ changes }), everything, NOW);
    expect(got).toEqual([
      { kind: "change_agreement", agreementId: AGR, title: "Ridgeway NDA", change: { action: "rename", title: "Ridgeway mutual NDA" } },
      { kind: "change_agreement", agreementId: AGR, title: "Ridgeway NDA", change: { action: "set_variable", key: "client_name", value: "Ridgeway Holdings", was: "Ridgeway" } },
    ]);
    expect(runAgreementAction.mock.calls.every(([name]) => name === "list_agreements" || name === "get_agreement")).toBe(true);
    expect(runAgreementAction.mock.calls.every(([, , by]) => by === "chat")).toBe(true);
  });

  it("proposes filling in a variable the agreement uses but has no value for yet", async () => {
    agreements(detail({ variables: {}, usedVariables: ["Contact.Name"] }));
    listRecentDocumentsOn.mockResolvedValue({ docs: [] });
    const changes = [{ id: AGR, action: "set_variable", title: "", key: "Contact.Name", value: "Ridgeway Holdings", markup: "", after: "" }];
    expect(await proposedChanges("set the contact name in the Ridgeway NDA to Ridgeway Holdings", null, replies({ changes }), everything, NOW)).toEqual([
      { kind: "change_agreement", agreementId: AGR, title: "Ridgeway NDA", change: { action: "set_variable", key: "Contact.Name", value: "Ridgeway Holdings", was: null } },
    ]);
  });

  it("calls no model for an agreement that is no longer a draft", async () => {
    const calls = { n: 0 };
    agreements(detail({ status: "sent" }));
    listRecentDocumentsOn.mockResolvedValue({ docs: [] });
    expect(await proposedChanges("rename the Ridgeway NDA", null, replies({}, calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });

  it("still proposes the other kinds when one lookup fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    agreements(detail());
    listRecentDocumentsOn.mockRejectedValue(new Error("down"));
    const got = await proposedChanges("rename the Ridgeway NDA", null, replies({ changes: [{ id: AGR, action: "rename", title: "Ridgeway mutual NDA", key: "", value: "", markup: "", after: "" }] }), everything, NOW);
    expect(got).toHaveLength(1);
  });
});

describe("what the answer is told about a change asked for", () => {
  it("is told that a card offers the change, only when a change is asked for", () => {
    expect(changeNote("what is on my calendar")).toBeNull();
    for (const q of ["reschedule my call with tim to friday", "change 30 days to 45 days in the Bellhaven letter", "rename the Ridgeway NDA"]) {
      expect(changeNote(q)?.is).toContain("on a card under the answer");
    }
  });

  it("is told a card is there, or that nothing was found, once the search is back; neither before", () => {
    const q = "rename the Ridgeway NDA";
    expect(changeNote(q, true)?.is).toContain("a card IS shown");
    expect(changeNote(q, true)?.is).not.toContain("if Spector finds it");
    expect(changeNote(q, false)?.is).toContain("NO card is shown");
    expect(changeNote(q, null)?.is).toContain("if Spector finds it");
    expect(changeNote("what is on my calendar", true)).toBeNull();
    // Every field a card can change is named, or the answer says Spector can't change it (seen live: industry).
    for (const field of ["email", "phone", "address", "website", "industry", "status", "jurisdiction", "fee terms"]) expect(changeNote(q, false)?.is).toContain(field);
  });
});

describe("a change to a client's or a matter's field, asked for in chat", () => {
  const CLIENT = "44444444-4444-4444-8444-444444444444";
  const MATTER = "55555555-5555-4555-8555-555555555555";
  const client = { id: CLIENT, name: "Bellhaven Marine", email: null, phone: "415-555-0100", address: null, domain: null, industry: null, status: "lead" };
  const matter = { id: MATTER, name: "Pier lease", clientName: "Bellhaven Marine", jurisdiction: "CA", feeTerms: "hourly" };
  const one = (rows: unknown[]) => ({ rows, total: rows.length, page: 1 });

  it("is looked for only when a field chat can change is asked to change", () => {
    expect(asksToSetField("change Bellhaven's phone to 415-555-0199")).toBe(true);
    expect(asksToSetField("what is Bellhaven's phone number")).toBe(false);
    expect(asksToSetField("change the Bellhaven letter")).toBe(false);
    for (const q of ["Bellhaven's new email is ops@bellhaven.example", "Add 415-555-0199 as Bellhaven's phone", "Mark Bellhaven as a former client", "Bellhaven is now a lead", "Put the Pier lease matter on a flat fee", "The venue for the Pier lease matter should be New York", "Bellhaven moved its office to 12 Main St, Oakland"]) expect(asksToSetField(q), q).toBe(true);
    for (const q of ["Who is the lead on Bellhaven?", "Summarize Bellhaven's fee history", "What's Bellhaven's new address?", "List the new leads and their phone numbers"]) expect(asksToSetField(q), q).toBe(false);
  });

  it("proposes the field with what it holds now, for a record found by the question's words, never by the new value", async () => {
    listClients.mockResolvedValue(one([client]));
    const changes = [{ id: CLIENT, field: "phone", value: "415-555-0199" }, { id: CLIENT, field: "email", value: "ops@bellhaven.example" }];
    const got = await proposedChanges("update Bellhaven's phone to 415-555-0199 and set the email to ops@bellhaven.example", null, replies({ changes }), everything, NOW);
    expect(got).toEqual([
      { kind: "set_field", object: "client", recordId: CLIENT, title: "Bellhaven Marine", property: "phone", label: "Phone", was: "415-555-0100", value: "415-555-0199" },
      { kind: "set_field", object: "client", recordId: CLIENT, title: "Bellhaven Marine", property: "email", label: "Email", was: null, value: "ops@bellhaven.example" },
    ]);
    const searched = listClients.mock.calls.map(([q]) => (q as { q: string }).q);
    expect(searched).toContain("bellhaven");
    expect(searched.some((w) => /@|phone|email|415/.test(w))).toBe(false);
  });

  it("proposes a matter's fee terms from its options, and drops a value the record's own rule refuses", async () => {
    listMatters.mockResolvedValue(one([matter]));
    listClients.mockResolvedValue(one([client]));
    const changes = [{ id: MATTER, field: "fee_terms", value: "contingency" }, { id: CLIENT, field: "email", value: "not an email" }];
    const got = await proposedChanges("switch the Pier lease fee terms to contingency and set Bellhaven's email", null, replies({ changes }), everything, NOW);
    expect(got).toEqual([
      { kind: "set_field", object: "matter", recordId: MATTER, title: "Pier lease (Bellhaven Marine)", property: "fee_terms", label: "Fee terms", was: "hourly", value: "contingency" },
    ]);
  });

  it("is looked for when a name, a lawyer or a matter's stage is asked to change", () => {
    for (const q of ["Rename the client Bob to Robert Hale", "Move the Pier lease matter to Engagement", "Marcus is taking over the Pier lease matter", "Assign Bellhaven to Dana", "Advance the Pier lease case to Open"]) expect(asksToSetField(q), q).toBe(true);
    for (const q of ["Which stage is the Pier lease matter in?", "How many matters moved to Open this month?"]) expect(asksToSetField(q), q).toBe(false);
  });

  it("proposes a lawyer and a stage by id, with the names for the card to read", async () => {
    const DANA = "66666666-6666-4666-8666-666666666666";
    const MARCUS = "77777777-7777-4777-8777-777777777777";
    const CONFLICTS = "88888888-8888-4888-8888-888888888888";
    const ENGAGEMENT = "99999999-9999-4999-8999-999999999999";
    const CLOSED = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    listMatters.mockResolvedValue(one([{ ...matter, leadId: DANA, leadName: "Dana Whitfield" }]));
    clientFacets.mockResolvedValue({ attorneys: [{ value: DANA, label: "Dana Whitfield" }, { value: MARCUS, label: "Marcus Hale" }], practices: [] });
    getMatterRecord.mockResolvedValue({
      matter: { intakeStageId: CONFLICTS, workStageId: null },
      work: null,
      intake: { stages: [{ id: CONFLICTS, name: "Conflicts", kind: "active" }, { id: ENGAGEMENT, name: "Engagement", kind: "active" }, { id: CLOSED, name: "Closed", kind: "closed" }] },
    });
    const changes = [{ id: MATTER, field: "lead_id", value: "Marcus Hale" }, { id: MATTER, field: "stage", value: "Engagement" }];
    const model = replies({ changes });
    const got = await proposedChanges("Marcus is taking over the Pier lease matter, and move it to Engagement", null, model, everything, NOW);
    const card = { kind: "set_field", object: "matter", recordId: MATTER, title: "Pier lease (Bellhaven Marine)" };
    expect(got).toEqual([
      { ...card, property: "lead_id", label: "Lead lawyer", was: DANA, value: MARCUS, shown: { was: "Dana Whitfield", value: "Marcus Hale" } },
      { ...card, property: "stage", label: "Stage", was: CONFLICTS, value: ENGAGEMENT, shown: { was: "Conflicts", value: "Engagement" } },
    ]);
    // Closing has its own page: Closed is never offered, so a card can't ask for it.
    expect(await proposedChanges("move the Pier lease matter to Closed", null, replies({ changes: [{ id: MATTER, field: "stage", value: "Closed" }] }), everything, NOW)).toEqual([]);
  });

  it("calls no model when no client or matter is found", async () => {
    const calls = { n: 0 };
    expect(await proposedChanges("change Bellhaven's phone to 415-555-0199", null, replies({}, calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });
});

describe("a message for a firm channel, asked for in chat", () => {
  const CLIENT = "44444444-4444-4444-8444-444444444444";
  const CHANNEL = "66666666-6666-4666-8666-666666666666";
  const client = { id: CLIENT, name: "Bellhaven Marine", email: null, phone: null, address: null, domain: null, industry: null, status: "client" };
  const drafts = [{ id: CHANNEL, text: "The lease is signed." }];

  it("is looked for only when a message to the firm's own people is asked for", () => {
    expect(asksToMessage("tell the Bellhaven team the lease is signed")).toBe(true);
    expect(asksToMessage("post in the Bellhaven channel that the lease is signed")).toBe(true);
    expect(asksToMessage("message Bellhaven that the lease is signed")).toBe(true);
    for (const q of ["Tell Marcus the draft is ready", "ping dana: the hearing moved", "Post in #general that the office is closed Friday", "DM Marcus that I'm running late", "Let Dana know the lease is signed"]) expect(asksToMessage(q), q).toBe(true);
    for (const q of ["Tell me about the Bellhaven lease", "Remind me to call Bob", "Let me know what changed", "What did Marcus post yesterday?"]) expect(asksToMessage(q), q).toBe(false);
    expect(asksToMessage("what did the team say about Bellhaven")).toBe(false);
    for (const q of ["Give the Bellhaven team a heads up that the lease is signed", "Draft a note to the Pier lease team: hearing moved to January 12", "Flag for the Ridgeway group that closing is delayed", "Inform everyone on Bellhaven that the deposit arrived", "Loop in the partners on Bellhaven: the lease is signed", "Share with the Bellhaven team that the deposit arrived"]) expect(asksToMessage(q), q).toBe(true);
  });

  it("proposes the draft for the channel of a client found by the question's words, and saves nothing", async () => {
    listClients.mockResolvedValue({ rows: [client], total: 1, page: 1 });
    sqlRows.mockImplementation(async (_q: unknown, sql: unknown) => (/^select id, client_id, matter_id/.test(String(sql)) ? [{ id: CHANNEL, client_id: CLIENT, matter_id: null }] : []));
    const got = await proposedChanges("tell the Bellhaven team the lease is signed", null, replies({ drafts }), everything, NOW);
    expect(got).toEqual([{ kind: "draft_message", channelId: CHANNEL, title: "Bellhaven Marine", text: "The lease is signed." }]);
    expect(sqlRows.mock.calls.some((c) => /^select id, client_id, matter_id from public\.channels/.test(String(c[1])))).toBe(true);
  });

  it("proposes a direct message to the one colleague named, and a draft in a firm channel named", async () => {
    const MARCUS = "77777777-7777-4777-8777-777777777777";
    const GENERAL = "88888888-8888-4888-8888-888888888888";
    listClients.mockResolvedValue({ rows: [], total: 0, page: 1 });
    sqlRows.mockImplementation(async (_q: unknown, sql: unknown, params: unknown) =>
      /from public\.workspace_members/.test(String(sql))
        ? [{ id: MARCUS, name: "Marcus Hale" }, { id: "99999999-9999-4999-8999-999999999999", name: "Priya Shah" }]
        : /c\.name = any/.test(String(sql)) && (params as unknown[][])[1]!.includes("general")
          ? [{ id: GENERAL, name: "general" }]
          : [],
    );
    const model = (id: string) => replies({ drafts: [{ id, text: "The draft is ready." }] });
    expect(await proposedChanges("Tell Marcus the draft is ready", null, model(MARCUS), everything, NOW)).toEqual([
      { kind: "draft_message", channelId: null, to: MARCUS, title: "Marcus Hale", text: "The draft is ready." },
    ]);
    expect(await proposedChanges("Post in #general that the draft is ready", null, model(GENERAL), everything, NOW)).toEqual([
      { kind: "draft_message", channelId: GENERAL, title: "#general", text: "The draft is ready." },
    ]);
    // Nobody named: nothing is asked of the model.
    expect(await proposedChanges("Tell Jordan the draft is ready", null, model(MARCUS), everything, NOW)).toEqual([]);
  });

  it("finds the firm's main channel by \"#general\" or \"the general channel\", whatever the firm named it", async () => {
    const MAIN = "88888888-8888-4888-8888-888888888888";
    listClients.mockResolvedValue({ rows: [], total: 0, page: 1 });
    // The database's part: the main channel comes back only when the third parameter says it was asked for.
    sqlRows.mockImplementation(async (_q: unknown, sql: unknown, params: unknown) =>
      /c\.kind = 'general' and \$3/.test(String(sql)) && (params as unknown[])[2] === true ? [{ id: MAIN, name: "firm-general" }] : [],
    );
    const model = replies({ drafts: [{ id: MAIN, text: "The office closes early." }] });
    const card = [{ kind: "draft_message", channelId: MAIN, title: "#firm-general", text: "The office closes early." }];
    expect(await proposedChanges("Post in #general that the office closes early", null, model, everything, NOW)).toEqual(card);
    expect(await proposedChanges("Post to the general channel that the office closes early", null, model, everything, NOW)).toEqual(card);
    expect(await proposedChanges("Post in #random that the office closes early", null, model, everything, NOW)).toEqual([]);
  });

  it("calls no model when no client or matter is found, or when it has no channel the member can read", async () => {
    const calls = { n: 0 };
    expect(await proposedChanges("tell the Bellhaven team the lease is signed", null, replies({ drafts }, calls), everything, NOW)).toEqual([]);
    listClients.mockResolvedValue({ rows: [client], total: 1, page: 1 });
    expect(await proposedChanges("tell the Bellhaven team the lease is signed", null, replies({ drafts }, calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });
});

describe("something new asked for in chat", () => {
  const CLIENT = "44444444-4444-4444-8444-444444444444";
  const MATTER = "55555555-5555-4555-8555-555555555555";
  const ME = "12121212-1212-4121-8121-121212121212";
  const matter = { id: MATTER, number: "1243", name: "Pier lease", clientId: CLIENT, clientName: "Bellhaven Marine" };
  const one = (rows: unknown[]) => ({ rows, total: rows.length, page: 1 });
  const finding = (items: unknown[], calls = { n: 0 }): StructuredModel => ({ generate: async () => (calls.n++, { data: { items } }) }) as unknown as StructuredModel;
  const blank = { passages: [], who: null, when: null, hours: null, event: null, template: null };

  it("is looked for only when a task, an event or time is asked to be made", () => {
    for (const q of ["Add a task on the Pier lease matter to send the estoppel", "Schedule a call with Bellhaven on Friday at 2 pm", "Log 1.5 hours on the Pier lease matter for drafting", "Remind me to call Bellhaven tomorrow"]) expect(asksForNew(q), q).toBe(true);
    for (const q of ["What tasks are open on the Pier lease matter?", "Move Thursday's call with Bellhaven to Friday", "Summarize the Pier lease", "Change Bellhaven's phone to 415-555-0199"]) expect(asksForNew(q), q).toBe(false);
  });

  it("offers a task, a dated event and timed work on the one matter named, and nothing that still needs filling in", async () => {
    listMatters.mockResolvedValue(one([matter]));
    const on = { clientId: CLIENT, matterId: MATTER, name: "Pier lease" };
    const items = [
      { ...blank, kind: "task", text: "Send the estoppel to the landlord" },
      { ...blank, kind: "event", text: "Call with Bellhaven", when: "on Friday at 2 pm", event: "meeting" },
      { ...blank, kind: "time", text: "Drafting the estoppel", hours: "1.5 hours" },
    ];
    const q = "On the Pier lease matter: add a task to send the estoppel to the landlord, schedule a call with Bellhaven on Friday at 2 pm, and log 1.5 hours for drafting the estoppel";
    const got = await proposedChanges(q, null, finding(items), everything, NOW);
    expect(got).toEqual([
      { kind: "add_task", title: "Send the estoppel to the landlord", on, assignee: { id: ME, name: "Dana Whitfield" }, day: null, time: null, remind: false, notes: "" },
      { kind: "add_event", title: "Call with Bellhaven", on, type: "meeting", day: "2027-01-01", time: { from: "14:00", to: "15:00" }, notes: "" },
      { kind: "log_time", title: "Drafting the estoppel", on, day: "2026-12-28", minutes: 90 },
    ]);
    // An event with no day and work with no length can't be confirmed from a chat card: neither is offered.
    const open = [{ ...blank, kind: "event", text: "Call with Bellhaven", event: "meeting" }, { ...blank, kind: "time", text: "Drafting the estoppel" }];
    expect(await proposedChanges("On the Pier lease matter, schedule a call with Bellhaven and log time for drafting the estoppel", null, finding(open), everything, NOW)).toEqual([]);
  });

  it("starts a draft agreement from the firm's template that fits, only when a new one is asked for", async () => {
    const TEMPLATE = "abababab-abab-4bab-8bab-abababababab";
    for (const q of ["Start an NDA for Bellhaven", "Draft a new engagement letter for Bellhaven", "Create a mutual NDA for Bellhaven", "I need a retainer agreement for Bellhaven"]) expect(asksForNewAgreement(q), q).toBe(true);
    for (const q of ["Make the Bellhaven NDA mutual", "Rename the NDA to Mutual NDA", "What agreements does Bellhaven have?", "Send the NDA to Bellhaven"]) expect(asksForNewAgreement(q), q).toBe(false);
    listClients.mockResolvedValue(one([{ id: CLIENT, name: "Bellhaven Marine" }]));
    listMatters.mockResolvedValue(one([]));
    sqlRows.mockImplementation(async (_q: unknown, sql: unknown) => (/from public\.agreement_templates/.test(String(sql)) ? [{ id: TEMPLATE, name: "Mutual NDA" }] : []));
    const item = { ...blank, kind: "agreement", text: "NDA for Bellhaven Marine", template: 1 };
    expect(await proposedChanges("Start an NDA for Bellhaven", null, finding([item]), everything, NOW)).toEqual([
      { kind: "start_agreement", title: "NDA for Bellhaven Marine", on: { clientId: CLIENT, matterId: null, name: "Bellhaven Marine" }, template: { id: TEMPLATE, name: "Mutual NDA" } },
    ]);
    // An agreement the finder offers for a request that asked for none is not a card.
    expect(await proposedChanges("Add a task for Bellhaven to review the NDA", null, finding([item]), everything, NOW)).toEqual([]);
  });

  it("calls no model when no one client or matter is named", async () => {
    const calls = { n: 0 };
    expect(await proposedChanges("Add a task to send the estoppel", null, finding([], calls), everything, NOW)).toEqual([]);
    listMatters.mockResolvedValue(one([matter, { ...matter, id: CLIENT, name: "Pier sublease" }]));
    expect(await proposedChanges("Add a task on the Pier matter to send the estoppel", null, finding([], calls), everything, NOW)).toEqual([]);
    expect(calls.n).toBe(0);
  });
});
