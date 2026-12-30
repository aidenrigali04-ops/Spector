// @vitest-environment jsdom
import type { HandOn, HandOnItem } from "@spector/core/docs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";

const confirmNew = vi.fn();
const undoNew = vi.fn();
const confirmMessageDraft = vi.fn();
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ moveEvent: vi.fn() }));
vi.mock("@/server/chat/change-actions", () => ({
  confirmNew: (...a: unknown[]) => confirmNew(...a),
  undoNew: (...a: unknown[]) => undoNew(...a),
  confirmMessageDraft: (...a: unknown[]) => confirmMessageDraft(...a),
}));
const { HandOnCards } = await import("./hand-on");

/* Work handed on from a document: what each card lets a person change, and that what's confirmed is what the card says. */

type Handed = Extract<HandOn, { status: "handed" }>;
const PEOPLE = [{ id: "u1", name: "Dana Okafor" }, { id: "u2", name: "Sam Reyes" }];
const PLACE = { index: 3, label: "4.2", text: "The tenant shall send the receipts." };
const on = { clientId: "c1", matterId: "m1", name: "Harbor lease" };
const wholeFirm = { clientId: "c1", matterId: null, name: "Harbor Supply" };
const task = { kind: "add_task" as const, title: "Send the receipts", on, assignee: PEOPLE[1]!, day: "2027-03-03", time: null, remind: false, notes: "" };
const event = { kind: "add_event" as const, title: "Closing", on, type: "meeting" as const, day: "2027-03-03", time: null, notes: "" };
const time = { kind: "log_time" as const, title: "Drafting the letter", on, day: "2026-12-29", minutes: null };
const item = (proposal: HandOnItem["proposal"], over: Partial<HandOnItem> = {}): HandOnItem => ({ proposal, from: [], unsure: [], notes: [], ...over });
const LINK = `${location.origin}/docs/d1`;

let root: Root;
const onGoTo = vi.fn();
beforeAll(() => void ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true));
beforeEach(() => {
  vi.clearAllMocks();
  confirmNew.mockResolvedValue({ ok: true, href: "/matters/m1", made: { id: "n1", as: "then" } });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});
const show = (items: HandOnItem[], over: Partial<Handed> = {}) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <HandOnCards work={{ status: "handed", items, cant: [], dropped: 0, people: PEOPLE, ...over }} doc={{ id: "d1", title: "Demand letter" }} onGoTo={onGoTo} />
      </TooltipProvider>,
    ),
  );
const text = () => document.body.textContent!;
const field = <T extends HTMLElement = HTMLInputElement>(label: string, n = 0) => {
  const found = [...document.querySelectorAll("label")].filter((l) => l.textContent!.startsWith(label))[n]!;
  return document.getElementById(found.htmlFor) as T;
};
const set = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
const buttons = (t: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === t);
const press = (t: string, n = 0) => act(async () => buttons(t)[n]!.click());

describe("cards of work from a document", () => {
  it("makes the task as it was changed on the card, with the way back to the document", async () => {
    show([item(task, { from: [PLACE] })]);
    expect(text()).toContain("Confirm this");
    expect([...field<HTMLSelectElement>("For").options].map((o) => o.textContent)).toEqual(["Dana Okafor (you)", "Sam Reyes"]);
    set(field("Task"), "Send every receipt");
    set(field<HTMLSelectElement>("For") as never, "u1");
    set(field("Due"), "2027-03-05");
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith({ ...task, title: "Send every receipt", assignee: PEOPLE[0], day: "2027-03-05", notes: `From “Demand letter”: ${LINK}` });
    // What was made is said as it was made, and can't be typed in any more.
    expect(text()).toContain("Send every receipt");
    expect(document.querySelectorAll("input")).toHaveLength(0);
    expect(document.querySelector("a[href='/matters/m1']")!.getAttribute("target")).toBe("_blank");
  });

  it("can have its day taken out, and is confirmed one by one", async () => {
    show([item(task), item({ ...task, title: "Call the tenant" })]);
    expect(text()).toContain("2 to confirm, one by one");
    set(field("Due", 1), "");
    await press("Confirm", 1);
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "Call the tenant", day: null }));
    expect(field("Task").value).toBe("Send the receipts");
    expect(buttons("Confirm")).toHaveLength(1);
  });

  it("is due at the time it's given, with a reminder for whoever it's for when that's asked", async () => {
    show([item({ ...task, remind: true }), item({ ...task, day: null, remind: true })]);
    expect(text()).toContain("Remind Sam Reyes when it's due, at 9:00 AM");
    expect(text()).toContain("Choose the day it's due to be reminded.");
    set(field("Time"), "15:00");
    set(field<HTMLSelectElement>("For") as never, "u1");
    expect(text()).toContain("Remind me when it's due");
    expect(text()).not.toContain("9:00 AM");
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ time: "15:00", remind: true }));
    expect(text()).toContain("Mar 3, 2027, 3:00 PM, with a reminder");
  });

  it("keeps an event's own notes beside the link, and can't begin one at the last minute of a day", async () => {
    show([item({ ...event, notes: "By 11:59 PM." })]);
    set(field("Starts"), "23:59");
    expect(text()).toContain("Clear the start to put it on all day.");
    expect(buttons("Confirm")[0]!.disabled).toBe(true);
    set(field("Starts"), "");
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ time: null, notes: `By 11:59 PM.\nFrom “Demand letter”: ${LINK}` }));
  });

  it("moves the keyboard on when one is dismissed", async () => {
    show([item(task), item(event)]);
    await press("Dismiss");
    expect(document.activeElement).toBe(document.querySelector("li"));
    expect(document.activeElement!.textContent).toContain("Put a meeting on the calendar for Harbor lease");
  });

  it("says so when the last one is dismissed, so the keyboard has somewhere to go", async () => {
    const onEmpty = vi.fn();
    act(() =>
      root.render(
        <TooltipProvider>
          <HandOnCards work={{ status: "handed", items: [item(task), item(event)], cant: [], dropped: 0, people: PEOPLE }} doc={{ id: "d1", title: "Demand letter" }} onGoTo={onGoTo} onEmpty={onEmpty} />
        </TooltipProvider>,
      ),
    );
    await press("Dismiss");
    expect(onEmpty).not.toHaveBeenCalled();
    await press("Dismiss");
    expect(onEmpty).toHaveBeenCalledOnce();
  });

  it("gives an event an hour from the time it's given, and none until there's a day", async () => {
    show([item({ ...event, day: null })]);
    expect(buttons("Confirm")[0]!.disabled).toBe(true);
    expect(text()).toContain("Choose the day.");
    set(field("Day"), "2027-03-04");
    set(field("Starts"), "14:30");
    expect(field("Ends").value).toBe("15:30");
    set(field("Ends"), "14:00");
    expect(text()).toContain("It ends before it starts.");
    set(field("Ends"), "16:00");
    set(field<HTMLSelectElement>("Kind") as never, "hearing");
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ day: "2027-03-04", time: { from: "14:30", to: "16:00" }, type: "hearing" }));
  });

  it("reads hours as they're typed, and waits while they aren't a length of time", async () => {
    show([item(time)]);
    expect(text()).toContain("The client may see this on their invoice.");
    expect(buttons("Confirm")[0]!.disabled).toBe(true);
    set(field("Hours"), "1h30m");
    expect(buttons("Confirm")[0]!.disabled).toBe(false);
    set(field("Hours"), "a while");
    expect(buttons("Confirm")[0]!.disabled).toBe(true);
    set(field("Hours"), "1.2");
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith({ ...time, minutes: 72 });
  });

  it("puts the document's link in a message, and saves what's written there as a draft", async () => {
    confirmMessageDraft.mockResolvedValue({ ok: true, href: "/messages/ch1" });
    show([item({ kind: "draft_message", channelId: "ch1", title: "Harbor lease", text: "The letter is ready." })]);
    const box = field<HTMLTextAreaElement>("To the Harbor lease channel");
    expect(box.value).toBe(`The letter is ready.\n${LINK}`);
    set(box as never, "It's ready.");
    await press("Confirm");
    expect(confirmMessageDraft).toHaveBeenCalledExactlyOnceWith({ kind: "draft_message", channelId: "ch1", title: "Harbor lease", text: "It's ready." }, false);
  });

  it("says the whole firm sees what's on no matter, and leaves the document's name out of it", async () => {
    show([item({ ...task, on: wholeFirm })]);
    expect(text()).toContain("so everyone in the firm can see it.");
    await press("Confirm");
    expect(confirmNew).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ notes: `From a document: ${LINK}` }));
  });

  it("goes to the passage it came from, and says what to check and what was noted", async () => {
    show([item(task, { from: [PLACE], unsure: ["March 5"], notes: ["There's already a task like this."] })]);
    expect(text()).toContain("Check against the text: March 5");
    expect(text()).toContain("There's already a task like this.");
    await act(async () => document.querySelector<HTMLElement>("[aria-label^='Go to 4.2']")!.click());
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(PLACE);
  });

  it("says what couldn't be set up, what was left out, and when there was nothing at all", () => {
    show([item(task)], { cant: ["Time is logged on a matter."], dropped: 2, full: true });
    for (const said of ["Time is logged on a matter.", "2 more were left out", "There may be more."]) expect(text()).toContain(said);
    show([], { cant: ["Time is logged on a matter."] });
    expect(text()).not.toContain("couldn't tell what to set up");
    show([], { dropped: 1 });
    expect(text()).toContain("Spector couldn't tell what to set up from the document.");
  });
});
