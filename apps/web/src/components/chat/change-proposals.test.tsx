// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const moveEvent = vi.fn();
const deleteEvent = vi.fn();
const undoEventChange = vi.fn();
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({
  moveEvent: (...a: unknown[]) => moveEvent(...a),
  deleteEvent: (...a: unknown[]) => deleteEvent(...a),
  undoEventChange: (...a: unknown[]) => undoEventChange(...a),
}));
const confirmDocumentEdit = vi.fn();
const confirmAgreementChange = vi.fn();
const confirmFieldChange = vi.fn();
const confirmMessageDraft = vi.fn();
const confirmNew = vi.fn();
const undoNew = vi.fn();
vi.mock("@/server/chat/change-actions", () => ({
  confirmNew: (...a: unknown[]) => confirmNew(...a),
  undoNew: (...a: unknown[]) => undoNew(...a),
  confirmMessageDraft: (...a: unknown[]) => confirmMessageDraft(...a),
  confirmFieldChange: (...a: unknown[]) => confirmFieldChange(...a),
  confirmDocumentEdit: (...a: unknown[]) => confirmDocumentEdit(...a),
  confirmAgreementChange: (...a: unknown[]) => confirmAgreementChange(...a),
}));
const { ChangeProposals, KeptChangeProposals } = await import("./change-proposals");
const { applyChatEvent } = await import("@/lib/chat-turns");
const { parseChatLine } = await import("@/lib/chat-stream-client");

const proposal = {
  kind: "move_event" as const,
  eventId: "11111111-1111-4111-8111-111111111111",
  title: "Call with Tim Reyes",
  from: { startsAt: "2026-12-29T19:00:00.000Z", endsAt: "2026-12-29T19:30:00.000Z" },
  to: { startsAt: "2027-01-01T20:00:00.000Z", endsAt: "2027-01-01T20:30:00.000Z" },
};
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
function render(el: ReactElement) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(el));
}
const button = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);
const press = (t: string) => act(async () => void button(t)!.click());
const says = (t: string) => document.body.textContent?.includes(t) ?? false;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  moveEvent.mockReset();
  confirmDocumentEdit.mockReset();
  confirmAgreementChange.mockReset();
  confirmFieldChange.mockReset();
  confirmMessageDraft.mockReset();
  confirmNew.mockReset();
  undoNew.mockReset();
});

const edit = { kind: "edit_document" as const, documentId: "22222222-2222-4222-8222-222222222222", title: "Bellhaven letter", find: "within 30 days", replace: "within 45 days" };
const fill = {
  kind: "change_agreement" as const,
  agreementId: "33333333-3333-4333-8333-333333333333",
  title: "Ridgeway NDA",
  change: { action: "set_variable" as const, key: "client_name", value: "Ridgeway Holdings", was: "Ridgeway" },
};

describe("a document edit and an agreement change to confirm", () => {
  it("shows a document's words as they are and as suggested, adds the suggestion on Confirm, and links to the document with no Undo", async () => {
    confirmDocumentEdit.mockResolvedValue({ ok: true, href: `/docs/${edit.documentId}` });
    render(<ChangeProposals proposals={[edit]} />);
    expect(says("Suggest a change to Bellhaven letter")).toBe(true);
    expect(says("within 30 days")).toBe(true);
    expect(says("within 45 days")).toBe(true);
    expect(says("nothing in the document changes until someone accepts it")).toBe(true);
    expect(confirmDocumentEdit).not.toHaveBeenCalled();

    await press("Confirm");
    expect(confirmDocumentEdit).toHaveBeenCalledWith(edit);
    expect(says("Added as a suggestion.")).toBe(true);
    expect(document.querySelector(`a[href="/docs/${edit.documentId}"]`)).not.toBeNull();
    expect(button("Undo")).toBeUndefined();
    expect(moveEvent).not.toHaveBeenCalled();
  });

  it("shows an agreement's value before and after, changes it on Confirm, and says why when it is refused", async () => {
    confirmAgreementChange.mockResolvedValueOnce({ ok: false, message: "Only a draft can be changed." });
    render(<ChangeProposals proposals={[fill]} />);
    expect(says("Change client_name in Ridgeway NDA")).toBe(true);
    expect(says("Ridgeway Holdings")).toBe(true);
    await press("Confirm");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Only a draft can be changed.");

    confirmAgreementChange.mockResolvedValueOnce({ ok: true, href: `/agreements/${fill.agreementId}` });
    await press("Confirm");
    expect(confirmAgreementChange).toHaveBeenLastCalledWith(fill, false);
    expect(says("Changed.")).toBe(true);
    expect(document.querySelector(`a[href="/agreements/${fill.agreementId}"]`)).not.toBeNull();

    // The value is taken back through the same action.
    confirmAgreementChange.mockResolvedValueOnce({ ok: true, href: `/agreements/${fill.agreementId}` });
    await press("Undo");
    expect(confirmAgreementChange).toHaveBeenLastCalledWith(fill, true);
    expect(says("Changed back.")).toBe(true);
  });

  it("carries the new kinds through the stream", () => {
    const line = JSON.stringify({ type: "changes", proposals: [edit, fill] });
    const event = parseChatLine(line);
    expect(event).toMatchObject({ type: "changes", proposals: [{ kind: "edit_document" }, { kind: "change_agreement" }] });
  });
});

describe("a change to confirm under a chat answer", () => {
  it("changes nothing until Confirm, then moves the event to the new time and offers Undo, which moves it back", async () => {
    moveEvent.mockResolvedValue({ ok: true });
    render(<ChangeProposals proposals={[proposal]} />);
    expect(says("Move Call with Tim Reyes")).toBe(true);
    expect(says("Nothing changes until you confirm.")).toBe(true);
    expect(moveEvent).not.toHaveBeenCalled();

    await press("Confirm");
    expect(moveEvent).toHaveBeenCalledTimes(1);
    expect(moveEvent).toHaveBeenLastCalledWith(proposal.eventId, proposal.to);
    expect(says("Moved.")).toBe(true);

    await press("Undo");
    expect(moveEvent).toHaveBeenLastCalledWith(proposal.eventId, proposal.from);
    expect(says("Moved back.")).toBe(true);
    expect(button("Undo")).toBeUndefined();
  });

  it("cancels nothing until Confirm, then sends the event to the calendar's trash and offers Undo, which brings it back", async () => {
    const cancel = { kind: "cancel_event" as const, eventId: proposal.eventId, title: proposal.title, when: proposal.from };
    deleteEvent.mockReset().mockResolvedValue({ ok: true });
    undoEventChange.mockReset().mockResolvedValue({ ok: true });
    render(<ChangeProposals proposals={[cancel]} />);
    expect(says("Cancel Call with Tim Reyes")).toBe(true);
    expect(says("It leaves the calendar and can be brought back from the calendar's trash for 30 days.")).toBe(true);
    expect(deleteEvent).not.toHaveBeenCalled();

    await press("Confirm");
    expect(deleteEvent).toHaveBeenCalledTimes(1);
    expect(deleteEvent).toHaveBeenLastCalledWith(cancel.eventId);
    expect(says("Cancelled. It stays in the calendar's trash for 30 days.")).toBe(true);

    await press("Undo");
    expect(undoEventChange).toHaveBeenLastCalledWith({ restore: cancel.eventId });
    expect(says("Back on the calendar.")).toBe(true);
    // Back on the calendar, nothing about it is struck through.
    expect(document.querySelector(".line-through")).toBeNull();
    expect(moveEvent).not.toHaveBeenCalled();
  });

  it("cancels one time only of a repeating event, undoes it as the calendar says to, and says why when refused", async () => {
    const cancel = { kind: "cancel_event" as const, eventId: proposal.eventId, title: proposal.title, when: proposal.from, at: "2026-12-29T15:00:00Z", repeats: "Weekly on Tuesday" };
    deleteEvent.mockReset().mockResolvedValueOnce({ ok: false, message: "Only the organizer can delete this event." }).mockResolvedValue({ ok: true, undo: { drop: "made" } });
    undoEventChange.mockReset().mockResolvedValue({ ok: true });
    render(<ChangeProposals proposals={[cancel]} />);
    expect(says("Weekly on Tuesday. Only this one is cancelled.")).toBe(true);
    await press("Confirm");
    expect(says("Only the organizer can delete this event.")).toBe(true);
    await press("Confirm");
    expect(deleteEvent).toHaveBeenLastCalledWith(cancel.eventId, undefined, { scope: "this", at: cancel.at });
    await press("Undo");
    expect(undoEventChange).toHaveBeenLastCalledWith({ drop: "made" });
  });

  it("says why when the calendar refuses, and leaves Confirm to try again", async () => {
    moveEvent.mockResolvedValue({ ok: false, message: "Only the organizer can move this event." });
    render(<ChangeProposals proposals={[proposal]} />);
    await press("Confirm");
    expect(document.querySelector("[role=alert]")!.textContent).toBe("Only the organizer can move this event.");
    expect(button("Confirm")).toBeDefined();
  });

  it("is hidden by Dismiss without moving anything", async () => {
    render(<ChangeProposals proposals={[proposal]} />);
    await press("Dismiss");
    expect(document.querySelector("[data-testid=change-proposals]")).toBeNull();
    expect(moveEvent).not.toHaveBeenCalled();
  });

  it("is read from the stream and kept on its turn, and a line that is not a real change is not an event", () => {
    const line = JSON.stringify({ type: "changes", proposals: [proposal] });
    const e = parseChatLine(line);
    expect(e?.type).toBe("changes");
    expect(parseChatLine(JSON.stringify({ type: "changes", proposals: [{ ...proposal, eventId: "nope" }] }))).toBeNull();
    const turn = applyChatEvent({ id: "t", question: "q", document: null, reply: { kind: "pending" }, error: null } as never, e!);
    expect((turn as { changeProposals?: unknown[] }).changeProposals).toEqual([proposal]);
  });
});

describe("a client's field to confirm", () => {
  const field = {
    kind: "set_field" as const,
    object: "client" as const,
    recordId: "44444444-4444-4444-8444-444444444444",
    title: "Bellhaven Marine",
    property: "phone",
    label: "Phone",
    was: null,
    value: "415-555-0199",
  };

  it("shows what the field holds and would hold, changes it on Confirm, links to the client, and Undo puts it back", async () => {
    confirmFieldChange.mockResolvedValue({ ok: true, href: `/clients/${field.recordId}` });
    render(<ChangeProposals proposals={[field]} />);
    expect(says("Change phone of Bellhaven Marine")).toBe(true);
    expect(says("(empty)")).toBe(true);
    expect(says("415-555-0199")).toBe(true);
    expect(confirmFieldChange).not.toHaveBeenCalled();

    await press("Confirm");
    expect(confirmFieldChange).toHaveBeenLastCalledWith(field, false);
    expect(says("Changed.")).toBe(true);
    expect(document.querySelector(`a[href="/clients/${field.recordId}"]`)).not.toBeNull();

    await press("Undo");
    expect(confirmFieldChange).toHaveBeenLastCalledWith(field, true);
    expect(says("Changed back.")).toBe(true);
    expect(parseChatLine(JSON.stringify({ type: "changes", proposals: [field] }))).toMatchObject({ type: "changes", proposals: [{ kind: "set_field" }] });
  });
});

describe("a message draft to confirm", () => {
  const message = { kind: "draft_message" as const, channelId: "66666666-6666-4666-8666-666666666666", title: "Bellhaven Marine", text: "The lease is signed." };

  it("shows the channel and the message, saves it as a draft on Confirm, links to the channel, and Undo removes it", async () => {
    confirmMessageDraft.mockResolvedValue({ ok: true, href: `/messages/${message.channelId}` });
    render(<ChangeProposals proposals={[message]} />);
    expect(says("Draft a message in the Bellhaven Marine channel")).toBe(true);
    expect(says("The lease is signed.")).toBe(true);
    expect(says("Nothing is posted until you send it.")).toBe(true);
    expect(confirmMessageDraft).not.toHaveBeenCalled();

    await press("Confirm");
    expect(confirmMessageDraft).toHaveBeenLastCalledWith(message, false);
    expect(says("Saved as your draft.")).toBe(true);
    expect(document.querySelector(`a[href="/messages/${message.channelId}"]`)).not.toBeNull();

    await press("Undo");
    expect(confirmMessageDraft).toHaveBeenLastCalledWith(message, true);
    expect(says("Draft removed.")).toBe(true);
    expect(parseChatLine(JSON.stringify({ type: "changes", proposals: [message] }))).toMatchObject({ type: "changes", proposals: [{ kind: "draft_message" }] });
  });
});

describe("a card for something new", () => {
  const on = { clientId: "44444444-4444-4444-8444-444444444444", matterId: "55555555-5555-4555-8555-555555555555", name: "Harbor lease" };
  const task = { kind: "add_task" as const, title: "Send the receipts", on, assignee: { id: "88888888-8888-4888-8888-888888888888", name: "Sam Reyes" }, day: "2027-03-03", time: null, remind: false, notes: "" };
  const event = { kind: "add_event" as const, title: "Closing", on, type: "meeting" as const, day: "2027-03-03", time: { from: "14:00", to: "15:30" }, notes: "" };
  const made = { id: "77777777-7777-4777-8777-777777777777", as: "2027-03-01 09:00:00+00" };

  it("says what it makes, for whom and when, makes it on Confirm, and Undo takes back that one", async () => {
    confirmNew.mockResolvedValue({ ok: true, href: `/matters/${on.matterId}`, made });
    undoNew.mockResolvedValue({ ok: true });
    render(<ChangeProposals proposals={[task, event]} />);
    for (const t of ["Make a task on Harbor lease", "Send the receipts", "Sam Reyes", "Mar 3, 2027", "Put a meeting on the calendar", "2:00 PM to 3:30 PM"]) expect(says(t), t).toBe(true);
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledTimes(1);
    expect(confirmNew).toHaveBeenLastCalledWith(task);
    expect(says("Task made.")).toBe(true);
    expect(document.querySelector(`a[href="/matters/${on.matterId}"]`)!.textContent).toBe("Open the tasks");
    await press("Undo");
    expect(undoNew).toHaveBeenLastCalledWith("add_task", made);
    expect(says("Task deleted.")).toBe(true);
    // The other card is as it was.
    expect(button("Confirm")).toBeDefined();
  });

  it("keeps what it made when the undo is refused, so it can be tried again, and names each card's buttons apart", async () => {
    confirmNew.mockResolvedValue({ ok: true, href: "/calendar", made });
    undoNew.mockResolvedValueOnce({ ok: false, message: "Try again." }).mockResolvedValueOnce({ ok: true });
    render(<ChangeProposals proposals={[event]} />);
    expect(button("Confirm")!.getAttribute("aria-label")).toBe("Confirm: Put a meeting on the calendar for Harbor lease, Closing");
    await press("Confirm");
    await press("Undo");
    expect(document.querySelector("[role=alert]")!.textContent).toBe("Try again.");
    await press("Undo");
    expect(undoNew).toHaveBeenLastCalledWith("add_event", made);
    expect(says("Taken off the calendar.")).toBe(true);
  });

  it("can't be confirmed until it has what it needs", () => {
    const cases = [
      [{ ...task, title: "" }, "Give it a title."],
      [{ ...event, day: null }, "Choose the day."],
      [{ ...event, time: { from: "15:00", to: "14:00" } }, "It ends before it starts."],
      [{ kind: "log_time" as const, title: "", on, day: "2026-12-29", minutes: null }, "Say how long it took."],
    ] as const;
    render(<ChangeProposals proposals={cases.map(([p]) => p)} />);
    const confirms = [...document.querySelectorAll("button")].filter((b) => b.textContent === "Confirm");
    expect(confirms.map((b) => b.disabled)).toEqual([true, true, true, true]);
    for (const [, why] of cases) expect(says(why), why).toBe(true);
  });

  it("doesn't claim nothing was made when the answer never came", async () => {
    confirmNew.mockRejectedValue(new Error("offline"));
    render(<ChangeProposals proposals={[task]} />);
    await press("Confirm");
    expect(document.querySelector("[role=alert]")!.textContent).toBe("Spector couldn't tell whether that was made. Look there before you try again.");
  });
});

describe("cards after the page reads itself again", () => {
  it("are found again under their answer, each where it got to, with the rest still to confirm", async () => {
    moveEvent.mockResolvedValue({ ok: true });
    const two = [proposal, { ...proposal, eventId: "22222222-2222-4222-8222-222222222222", title: "Call with Dana Whitfield" }];
    render(<ChangeProposals proposals={two} keep="answer-1" />);
    await press("Confirm");
    expect(says("Moved.")).toBe(true);
    // The chat becomes its stored self: the live cards are unmounted, and the stored answer has none of its own.
    act(() => root?.unmount());
    document.body.innerHTML = "";
    render(<KeptChangeProposals id="answer-1" gone={<p>gone</p>} />);
    expect(says("gone")).toBe(false);
    expect(says("Moved.")).toBe(true);
    expect(button("Undo")).toBeTruthy();
    expect(says("Call with Dana Whitfield")).toBe(true);
    expect(button("Confirm")).toBeTruthy();
    // An answer nothing was kept for says its cards are gone, as after a reload.
    act(() => root?.unmount());
    document.body.innerHTML = "";
    render(<KeptChangeProposals id="answer-2" gone={<p>gone</p>} />);
    expect(says("gone")).toBe(true);
  });
});
