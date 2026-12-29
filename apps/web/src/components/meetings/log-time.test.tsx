// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetingDetail } from "@/server/meetings/queries";
import type { MeetingTime } from "@/server/meetings/time";

/* Logging one's time from a meeting's panel: what the dialog starts from, what is sent, and what a second try does. */

const actions = { meetingTime: vi.fn(), logMeetingTime: vi.fn() };
const notify = vi.fn();
vi.mock("@/app/(paper)/(app)/meetings/time-actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
const { LogTime } = await import("./log-time");

const TIME: MeetingTime = { matter: { id: "x1", label: "2026-004 · Bellhaven contract dispute" }, day: "2026-12-28", minutes: 50, words: "Phone call with Mara Quinlan", logged: 0, closed: null };
const MEETING = {
  id: "m1",
  title: "Settlement range with the carrier",
  matter: { id: "x1", name: "Bellhaven contract dispute" },
};
let root: Root;
const show = (over: object = {}) => act(() => root.render(<LogTime meeting={{ ...MEETING, ...over } as unknown as MeetingDetail} viewerId="u1" actionClass="a" subClass="s" />));
const row = () => document.querySelector<HTMLButtonElement>("button.a")!;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const alert = () => dialog()!.querySelector("[role=alert]")?.textContent;
const hours = () => dialog()!.querySelector("input")!;
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === name);
const click = (el: HTMLElement) => act(async () => el.click());
const open = async (time: Partial<MeetingTime> = {}) => {
  actions.meetingTime.mockResolvedValue({ ok: true, time: { ...TIME, ...time } });
  show();
  await click(row());
};
const set = (box: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")!.set!.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("Log your time", () => {
  it("waits until the meeting is on a matter", () => {
    show({ matter: null });
    expect(row().disabled).toBe(true);
    expect(row().textContent).toContain("File the meeting first");
  });

  it("starts from the meeting's length and who was there, never its title, and logs what they leave in it", async () => {
    await open();
    expect(dialog()!.textContent).toContain("2026-004 · Bellhaven contract dispute");
    expect(hours().value).toBe("0.83");
    const words = dialog()!.querySelector("textarea")!;
    expect(words.value).toBe("Phone call with Mara Quinlan");
    expect(dialog()!.textContent).not.toContain("Settlement range");
    await set(hours(), "1h15m");
    await set(words, "Phone call with Mara Quinlan about the carrier's offer");
    actions.logMeetingTime.mockResolvedValue({ ok: true });
    await click(button("Log time")!);
    expect(actions.logMeetingTime).toHaveBeenCalledExactlyOnceWith("m1", { from: "u1", matter: "x1", day: "2026-12-28", logged: 0, minutes: 75, narrative: "Phone call with Mara Quinlan about the carrier's offer", billable: "billable" });
    expect(dialog()).toBeNull();
    expect(notify).toHaveBeenCalledWith("Logged 1.25 h on 2026-004 · Bellhaven contract dispute");
  });

  it("is sent once when Enter is pressed twice", async () => {
    await open();
    let done = (_: unknown) => {};
    actions.logMeetingTime.mockReturnValue(new Promise((to) => (done = to)));
    const enter = () => act(async () => dialog()!.querySelector("form")!.requestSubmit());
    await enter();
    await enter();
    expect(actions.logMeetingTime).toHaveBeenCalledTimes(1);
    await act(async () => done({ ok: true }));
    expect(dialog()).toBeNull();
  });

  it("asks for hours it can read before it sends any, and starts with none when the meeting can't say", async () => {
    await open({ minutes: null });
    expect(hours().value).toBe("");
    expect(dialog()!.textContent).toContain("don't say how long you worked");
    await set(hours(), "a while");
    await click(button("Log time")!);
    expect(alert()).toContain("Enter the time as 1.5");
    expect(actions.logMeetingTime).not.toHaveBeenCalled();
  });

  it("shows time that a first try did save, and keeps what was typed when nothing is known", async () => {
    await open();
    await set(hours(), "0.5");
    actions.logMeetingTime.mockRejectedValueOnce(new Error("offline"));
    await click(button("Log time")!);
    expect(alert()).toContain("We couldn't tell whether it was saved");
    expect(hours().value).toBe("0.5");
    expect(dialog()!.textContent).not.toContain("already");
    actions.logMeetingTime.mockResolvedValueOnce({ ok: false, message: "Your time on this matter changed since you opened this.", time: { ...TIME, logged: 30 } });
    await click(button("Log time")!);
    expect(dialog()!.textContent).toContain("You have 0.5 h on this matter that day already.");
    expect(dialog()!.querySelector("a")!.getAttribute("href")).toBe("/invoices/time?week=2026-12-28");
    // Told so, they may still add to it.
    actions.logMeetingTime.mockResolvedValue({ ok: true });
    await click(button("Log time")!);
    expect(actions.logMeetingTime.mock.calls[2]![1]).toMatchObject({ logged: 30, minutes: 30 });
  });

  it("says why when no time can go on it, with nothing to fill in", async () => {
    await open({ closed: "not_started" });
    expect(dialog()!.textContent).toContain("hasn't started yet");
    expect(dialog()!.querySelector("input")).toBeNull();
    expect(button("Log time")).toBeUndefined();
    await click(button("Close")!);
    actions.meetingTime.mockResolvedValue({ ok: false, message: "You can't log time on this meeting." });
    await click(row());
    expect(dialog()).toBeNull();
    expect(notify).toHaveBeenCalledWith("You can't log time on this meeting.", { tone: "danger" });
  });
});
