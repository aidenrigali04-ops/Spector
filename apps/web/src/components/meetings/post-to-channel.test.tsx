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
const CHANNEL: MeetingChannel = { id: "ch1", name: "bellhaven-contract-dispute", archived: false, canPost: true, notForAll: false, posted: null };
let root: Root;
const show = (filed: object = { matter: MATTER, client: CLIENT }) => act(() => root.render(<PostToChannel meeting={{ id: "m1", timeZone: "America/New_York", matter: null, client: null, ...filed } as unknown as MeetingDetail} viewerId="u1" actionClass="a" subClass="s" />));
const row = () => document.querySelector<HTMLButtonElement>("button.a")!;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === name);
const alert = () => dialog()!.querySelector("[role=alert]")!.textContent;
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
    expect(actions.postMeeting).toHaveBeenCalledExactlyOnceWith("m1", { from: "u1", channel: "ch1", words: "Notes are up.", link: `${location.origin}/meetings/m1`, send: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(dialog()).toBeNull();
    expect(notify).toHaveBeenCalledWith("Posted to #bellhaven-contract-dispute");
  });

  it("keeps the words when it didn't go through, and tries the same message again", async () => {
    await open();
    await type("Notes are up.");
    actions.postMeeting.mockRejectedValueOnce(new Error("offline"));
    await click(button("Post")!);
    // It may be there, so what's sent again is the same, words and all.
    expect(alert()).toBe("We couldn't tell whether it was posted. Try again: it won't be posted twice.");
    expect(document.querySelector("textarea")!).toMatchObject({ value: "Notes are up.", readOnly: true });
    actions.postMeeting.mockResolvedValueOnce({ ok: false, message: "Couldn't save.", unsure: true });
    await click(button("Try again")!);
    expect(alert()).toContain("We couldn't tell");
    actions.postMeeting.mockResolvedValue({ ok: true, channel: { id: "ch1", name: CHANNEL.name } });
    await click(button("Try again")!);
    const [first, second, third] = actions.postMeeting.mock.calls.map(([, sent]) => sent as { send: string });
    expect([second, third]).toEqual([first, first]);
    // The next one is another message.
    await click(row());
    await click(button("Post")!);
    expect((actions.postMeeting.mock.calls[3]![1] as { send: string }).send).not.toBe(first!.send);
  });

  it("says why it was refused, with the words still there to change", async () => {
    await open();
    await type("Notes are up.");
    actions.postMeeting.mockResolvedValue({ ok: false, message: "This meeting was moved." });
    await click(button("Post")!);
    expect(alert()).toBe("This meeting was moved.");
    expect(document.querySelector("textarea")!).toMatchObject({ value: "Notes are up.", readOnly: false });
    expect(button("Post")).toBeDefined();
  });

  it("says when it's there already, and that not everyone there can open it", async () => {
    await open({ notForAll: true, posted: { by: "Sam Reyes", at: "2026-12-28T15:00:00Z", messageId: "msg1" } });
    expect(dialog()!.textContent).toContain("Sam Reyes posted it there on");
    expect(dialog()!.querySelector("a")!.getAttribute("href")).toBe("/messages/ch1?m=msg1");
    expect(dialog()!.textContent).toContain("The link opens only for those who can.");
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
