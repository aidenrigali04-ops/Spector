// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetingChannel } from "@/server/meetings/channel";
import type { MeetingDetail } from "@/server/meetings/queries";

/* Posting a meeting's link from its panel: what the dialog says first, what is sent, and that a second try is the same one. */

const actions = { meetingChannel: vi.fn(), postMeeting: vi.fn() };
const notify = vi.fn();
vi.mock("@/app/(paper)/(app)/meetings/channel-actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
const { PostToChannel } = await import("./post-to-channel");

const MATTER = { id: "x1", name: "Bellhaven contract dispute" };
const CLIENT = { id: "c1", name: "Bellhaven Marine" };
const CHANNEL: MeetingChannel = { id: "ch1", name: "bellhaven-contract-dispute", archived: false, canPost: true, onlyItsPeople: false, posted: null };
let root: Root;
const show = (filed: object = { matter: MATTER, client: CLIENT }) => act(() => root.render(<PostToChannel meeting={{ id: "m1", timeZone: "America/New_York", matter: null, client: null, ...filed } as unknown as MeetingDetail} actionClass="a" subClass="s" />));
const row = () => document.querySelector<HTMLButtonElement>("button.a")!;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === name);
const click = (el: HTMLElement) => act(async () => el.click());
const open = async (channel: Partial<MeetingChannel> = {}) => {
  actions.meetingChannel.mockResolvedValue({ ok: true, channel: { ...CHANNEL, ...channel } });
  show();
  await click(row());
};
const type = (words: string) =>
  act(async () => {
    const box = document.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, words);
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

describe("Post to the matter's channel", () => {
  it("names what the meeting is filed under, and waits until it is", async () => {
    show();
    expect(row().textContent).toContain("Post to the matter's channel");
    show({ client: CLIENT });
    expect(row().textContent).toContain("Post to the client's channel");
    show({});
    expect(row().disabled).toBe(true);
    expect(row().textContent).toContain("File the meeting first");
  });

  it("posts the words and the meeting's own link, and says where", async () => {
    await open();
    expect(dialog()!.textContent).toContain("Post to #bellhaven-contract-dispute");
    expect(dialog()!.textContent).toContain("No note is posted.");
    await type("Notes are up.");
    actions.postMeeting.mockResolvedValue({ ok: true, channel: { id: "ch1", name: CHANNEL.name } });
    await click(button("Post")!);
    expect(actions.postMeeting).toHaveBeenCalledExactlyOnceWith("m1", { words: "Notes are up.", link: `${location.origin}/meetings/m1`, send: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(dialog()).toBeNull();
    expect(notify).toHaveBeenCalledWith("Posted to #bellhaven-contract-dispute");
  });

  it("keeps the words when it didn't go through, and tries the same message again", async () => {
    await open();
    await type("Notes are up.");
    actions.postMeeting.mockRejectedValueOnce(new Error("offline"));
    await click(button("Post")!);
    expect(dialog()!.querySelector("[role=alert]")!.textContent).toBe("You're offline. It wasn't posted.");
    expect(document.querySelector("textarea")!.value).toBe("Notes are up.");
    actions.postMeeting.mockResolvedValue({ ok: true, channel: { id: "ch1", name: CHANNEL.name } });
    await click(button("Post")!);
    const [first, second] = actions.postMeeting.mock.calls.map(([, sent]) => sent as { send: string });
    expect(second).toEqual(first);
    // The next one is another message.
    await click(row());
    await click(button("Post")!);
    expect((actions.postMeeting.mock.calls[2]![1] as { send: string }).send).not.toBe(first!.send);
  });

  it("says when it's there already, and whom a private event's link opens for", async () => {
    await open({ onlyItsPeople: true, posted: { by: "Sam Reyes", at: "2026-12-28T15:00:00Z", messageId: "msg1" } });
    expect(dialog()!.textContent).toContain("Sam Reyes posted it there on");
    expect(dialog()!.querySelector("a")!.getAttribute("href")).toBe("/messages/ch1?m=msg1");
    expect(dialog()!.textContent).toContain("the link opens only for the people on it");
    expect(button("Post again")).toBeDefined();
  });

  it("offers nothing to write where nobody can post, and no dialog without a channel", async () => {
    await open({ canPost: false, archived: true });
    expect(dialog()!.textContent).toContain("This channel is archived");
    expect(document.querySelector("textarea")).toBeNull();
    expect(button("Post")).toBeUndefined();
    await click(button("Close")!);
    actions.meetingChannel.mockResolvedValue({ ok: false, message: "This meeting's channel can't be found." });
    await click(row());
    expect(dialog()).toBeNull();
    expect(notify).toHaveBeenCalledWith("This meeting's channel can't be found.", { tone: "danger" });
  });
});
