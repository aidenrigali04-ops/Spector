// @vitest-environment jsdom
import type { CommentReply } from "@spector/core/docs";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { CommentCard } from "./comment-card";
import type { CommentSpector, UnsentReply } from "./comment-spector";
import type { ThreadView } from "./comments-data";

/*
 * Spector in a comment thread: a reply goes in the box and nowhere else, never over what somebody typed meanwhile, and
 * the change a thread asks for is handed to the page. The route is comment-reply-route.test.ts's.
 */

const PAYMENT = { index: 1, label: null, text: "Coastline pays $18,500 at the closing." };
const THREAD = {
  id: "t1",
  authorId: "u2",
  authorName: "Sam Reyes",
  body: "Which payment is this?",
  createdAt: "2026-12-29T15:00:00.000Z",
  editedAt: null,
  reactions: [],
  anchor: { quote: "The payment", prefix: "", suffix: "", from: 1, to: 12 },
  resolvedAt: null,
  resolvedByName: null,
  assigneeId: null,
  assigneeName: null,
  replies: [],
} as unknown as ThreadView;
const DRAFTED: CommentReply = { status: "drafted", reply: "It's the $18,500 paid at the closing.", from: [PAYMENT], unsure: [] };

const settle = vi.fn<CommentSpector["settle"]>(async () => null);
const onRead = vi.fn();
const onGoTo = vi.fn<CommentSpector["onGoTo"]>(() => true);
const refused = vi.fn<NonNullable<CommentSpector["change"]>["refused"]>(() => null);
const change = vi.fn<NonNullable<CommentSpector["change"]>["open"]>();
const send = vi.fn(async () => true);
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const says = (reply: CommentReply) => Response.json({ reply, revision: 7 });
let root: Root;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  settle.mockResolvedValue(null);
  onGoTo.mockReturnValue(true);
  refused.mockReturnValue(null);
  fetched.mockImplementation(async () => says(DRAFTED));
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** The card, its reply kept outside it as the page keeps it. */
function Card({ thread, spector, active }: { thread: Partial<ThreadView>; spector: Partial<CommentSpector> | null; active: boolean }) {
  const [unsent, setUnsent] = useState<UnsentReply>();
  return <CommentCard thread={{ ...THREAD, ...thread }} active={active} viewerId="u1" timeZone="America/New_York" canComment send={send} members={[]} onActivate={() => undefined} onReturn={() => document.querySelector<HTMLElement>("#page")!.focus()} unsent={unsent} onUnsent={setUnsent} spector={spector && { docId: "d1", settle, onRead, onGoTo, change: { refused, open: change }, ...spector }} />;
}
const show = (spector: Partial<CommentSpector> | null = {}, thread: Partial<ThreadView> = {}, active = true) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <button type="button" id="page" />
        <Card thread={thread} spector={spector} active={active} />
      </TooltipProvider>,
    ),
  );
/** A reply that comes when it's told to. */
const slow = () => {
  let answer!: (r: Response) => void;
  fetched.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  return (reply: CommentReply = DRAFTED) => act(async () => answer(says(reply)));
};
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => button(name)!.click());
const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
const status = () => document.querySelector("[role=status]")!.textContent;
const sent = () => JSON.parse(fetched.mock.lastCall![1].body as string) as object;

describe("a reply drafted in a thread", () => {
  it("saves first, puts the reply in the box to be read, and posts nothing", async () => {
    show();
    await click("Draft a reply");
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/comment-reply");
    expect(sent()).toEqual({ comment: "t1" });
    expect(box().value).toBe("It's the $18,500 paid at the closing.");
    expect(document.activeElement).toBe(box());
    expect(status()).toBe("Drafted by Spector. Read it before you post it.");
    expect(onRead).toHaveBeenCalledExactlyOnceWith(7);
    expect(send).not.toHaveBeenCalled();
    expect(button("Back to my words")).toBeUndefined();
    await click(`Go to ${PAYMENT.text}`);
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(PAYMENT);
    // Posted as it now reads, by the box's own button.
    type("It's the closing payment.");
    await click("Reply");
    expect(send).toHaveBeenCalledExactlyOnceWith({ op: "reply", comment: "t1", body: "It's the closing payment." });
    expect(document.querySelector("[role=status]")?.textContent).toBeFalsy();
  });

  it("is written from what they typed, which one press brings back", async () => {
    show();
    type("closing one");
    await click("Draft a reply");
    expect(sent()).toEqual({ comment: "t1", words: "closing one" });
    expect(box().value).toBe("It's the $18,500 paid at the closing.");
    await click("Back to my words");
    expect(box().value).toBe("closing one");
    expect(button("Back to my words")).toBeUndefined();
  });

  it("never goes over what they typed while it was written", async () => {
    const answer = slow();
    show();
    await click("Draft a reply");
    expect(status()).toBe("Reading the document…");
    type("Never mind, found it.");
    await answer();
    expect(box().value).toBe("Never mind, found it.");
    expect(status()).toContain("your words were left as they are");
  });

  it("can be stopped, and what comes after is dropped", async () => {
    const answer = slow();
    show();
    await click("Draft a reply");
    await click("Stop");
    expect(fetched.mock.lastCall![1].signal!.aborted).toBe(true);
    await answer();
    expect(box().value).toBe("");
    expect(button("Draft a reply")).toBeDefined();
  });

  it("points out a figure nobody gave, until it's taken out", async () => {
    fetched.mockImplementationOnce(async () => says({ ...DRAFTED, reply: "It's the $19,500 one.", unsure: ["$19,500"] }));
    show();
    await click("Draft a reply");
    expect(document.body.textContent).toContain("Check against the text: $19,500");
    type("It's the closing one.");
    expect(document.body.textContent).not.toContain("Check against the text");
  });

  it("is still there when the card is folded and opened again, as what's typed is", async () => {
    show();
    type("closing one");
    await click("Draft a reply");
    show({}, {}, false);
    expect(document.querySelector("textarea")).toBeNull();
    expect(button("Your reply isn't posted yet")).toBeDefined();
    show();
    expect(box().value).toBe("It's the $18,500 paid at the closing.");
    expect(button(`Go to ${PAYMENT.text}`)).toBeDefined();
    await click("Back to my words");
    expect(box().value).toBe("closing one");
    await click("Reply");
    show({}, {}, false);
    expect(button("Your reply isn't posted yet")).toBeUndefined();
  });

  it("asked for again, is written from their words and not from its own last draft", async () => {
    const invented = { ...DRAFTED, reply: "It's the $19,500 one.", unsure: ["$19,500"] };
    fetched.mockImplementation(async () => says(invented));
    show();
    type("closing one");
    await click("Draft a reply");
    await click("Draft a reply");
    expect(sent()).toEqual({ comment: "t1", words: "closing one" });
    expect(document.body.textContent).toContain("Check against the text: $19,500");
    // Changed by them, it's their words now; what was to be checked in it still is.
    fetched.mockImplementation(async () => says({ ...invented, unsure: [] }));
    type("It's the $19,500 one, I think.");
    await click("Draft a reply");
    expect(sent()).toEqual({ comment: "t1", words: "It's the $19,500 one, I think." });
    expect(document.body.textContent).toContain("Check against the text: $19,500");
    await click("Back to my words");
    expect(box().value).toBe("It's the $19,500 one, I think.");
  });

  it("can be cleared from the box, their words still a press away", async () => {
    show();
    type("closing one");
    await click("Draft a reply");
    type("");
    expect(document.body.textContent).not.toContain("Drafted by Spector");
    await click("Back to my words");
    expect(box().value).toBe("closing one");
  });

  it("ends with Cancel and with Escape, and never takes the keyboard back", async () => {
    for (const end of [() => click("Cancel"), () => act(() => void box().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))]) {
      const answer = slow();
      show();
      type("closing one");
      await click("Draft a reply");
      await end();
      expect(fetched.mock.lastCall![1].signal!.aborted).toBe(true);
      await answer();
      expect(box().value).toBe("");
      expect(status()).toBe("");
      expect(document.activeElement).toBe(document.querySelector("#page"));
    }
  });

  it("leaves the keyboard where they've put it meanwhile", async () => {
    const answer = slow();
    show();
    await click("Draft a reply");
    act(() => document.querySelector<HTMLElement>("#page")!.focus());
    await answer();
    expect(box().value).toBe("It's the $18,500 paid at the closing.");
    expect(document.activeElement).toBe(document.querySelector("#page"));
  });

  it("is over once they post, whatever was said before", async () => {
    fetched.mockImplementationOnce(async () => says({ status: "declined", why: "That is yours to decide." }));
    show();
    type("Yes, agreed.");
    await click("Draft a reply");
    expect(status()).toBe("That is yours to decide.");
    await click("Reply");
    expect(status()).toBe("");
  });

  it("says why there's none, and leaves the box alone", async () => {
    show();
    type("hm");
    const cases: [() => Promise<Response>, string][] = [
      [async () => says({ status: "declined", why: "Whether it's enough is yours to decide." }), "Whether it's enough is yours to decide."],
      [async () => says({ status: "too_long" }), "This document is too long for Spector to read at once."],
      [async () => Response.json({ error: "The firm's AI budget is used up." }, { status: 429 }), "The firm's AI budget is used up."],
      [async () => new Response("<html>", { status: 502 }), "Spector couldn't draft a reply. Try again."],
      [async () => Promise.reject(new TypeError("offline")), "Spector couldn't be reached. Check your connection and try again."],
    ];
    for (const [answer, said] of cases) {
      fetched.mockImplementationOnce(answer);
      await click("Draft a reply");
      expect(status()).toBe(said);
      expect(box().value).toBe("hm");
    }
    settle.mockResolvedValueOnce("Your latest changes aren't saved yet.");
    fetched.mockClear();
    await click("Draft a reply");
    expect(status()).toBe("Your latest changes aren't saved yet.");
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("the change a thread asks for", () => {
  it("is handed to the page, which says when it can't be made", async () => {
    show();
    await click("Make this change");
    expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "t1" }));
    refused.mockReturnValueOnce("The words this comment was on aren't in the document any more.");
    await click("Make this change");
    expect(change).toHaveBeenCalledOnce();
    expect(status()).toBe("The words this comment was on aren't in the document any more.");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("isn't offered on a resolved thread, or where Spector changes nothing", () => {
    show({ change: null });
    expect([button("Draft a reply"), button("Make this change")].map(Boolean)).toEqual([true, false]);
    show({}, { resolvedAt: "2026-12-29T16:00:00.000Z", resolvedByName: "Dana Okafor" });
    expect(button("Make this change")).toBeUndefined();
  });
});

it("isn't in the thread at all where it's off", () => {
  show(null);
  expect(box()).toBeTruthy();
  expect([button("Draft a reply"), button("Make this change")]).toEqual([undefined, undefined]);
});
