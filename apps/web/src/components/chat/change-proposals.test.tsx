// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const moveEvent = vi.fn();
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ moveEvent: (...a: unknown[]) => moveEvent(...a) }));
const { ChangeProposals } = await import("./change-proposals");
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
