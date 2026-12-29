// @vitest-environment jsdom
import type { ConversationReading, MessageRow, SpectorAnswer } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Spector's answer in a conversation: what is asked of the server, what the card says of each kind of answer, and that
 * it's shared, stopped and dismissed only by whoever asked. Asking from the field is the composer's (composer.test.tsx).
 */

const shareAnswer = vi.fn();
vi.mock("@/server/messages/spector-actions", () => ({ shareAnswer: (...a: unknown[]) => shareAnswer(...a) }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
const { SpectorCard, useSpector } = await import("./spector");

const PRIYA = { id: "m9", by: "Priya Shah", at: "Mon, Dec 28, 2:14 PM", text: "On it. Redlines by Thursday." };
const ANSWERED: ConversationReading = { status: "answered", points: [{ text: "Priya has the redlines.", from: [PRIYA], unsure: [] }], dropped: 0, since: null };
const read = { from: "2026-12-01T00:00:00Z", to: "2026-12-28T20:00:00Z" };
const says = (reading: ConversationReading, more: Partial<SpectorAnswer> = {}) => Response.json({ reading, read, share: true, filed: false, notRead: [], ...more });
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onShared = vi.fn();
const onDone = vi.fn();
let root: Root;
let channel = "";
let n = 0;
let api: ReturnType<typeof useSpector>;

function Here({ me = "dana", thread = null as string | null, canPost = true, rows = [] as MessageRow[] }) {
  const spector = useSpector(me, channel, thread);
  // eslint-disable-next-line react-hooks/globals -- how the tests reach it
  api = spector;
  return (
    <TooltipProvider>
      <SpectorCard spector={spector} channelId={channel} thread={thread} canPost={canPost} rows={rows} onShared={onShared} onDone={onDone} />
    </TooltipProvider>
  );
}
const show = (props: Parameters<typeof Here>[0] = {}) => act(() => root.render(<Here {...props} />));
const ask = (question: string | null) => act(async () => void (await api.ask(question)));
const card = () => document.querySelector("section");
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
const click = (name: string) => act(async () => button(name)!.click());
const sent = (i = 0) => JSON.parse(fetched.mock.calls[i]![1].body as string) as Record<string, unknown>;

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
  channel = `c${n++}`;
  fetched.mockImplementation(async () => says(ANSWERED));
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("Spector's answer", () => {
  it("is asked for once, says only you see it, and leads to each message", async () => {
    show();
    expect(card()).toBeNull();
    await ask("Who has the redlines?");
    expect(fetched).toHaveBeenCalledOnce();
    expect(fetched.mock.calls[0]![0]).toBe(`/api/messages/${channel}/spector`);
    expect(sent()).toEqual({ kind: "question", thread: null, question: "Who has the redlines?", namesRecord: false, earlier: [] });
    expect(card()!.textContent).toContain("Only you can see this");
    expect(card()!.textContent).toContain("Priya has the redlines.");
    const link = card()!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(`/messages/${channel}?m=m9`);
    expect(link.textContent).toBe("Go to the message from Priya Shah, Mon, Dec 28, 2:14 PM");
  });

  it("knows what was asked before it, until it's dismissed", async () => {
    show();
    await ask("Who has the redlines?");
    await ask("And by when?");
    expect(sent(1).earlier).toEqual([{ question: "Who has the redlines?", answer: "Priya has the redlines." }]);
    await click("Dismiss");
    expect(card()).toBeNull();
    expect(onDone).toHaveBeenCalled();
    await ask("Who has 5.1?");
    expect(sent(2).earlier).toEqual([]);
  });

  it("is still there when an answer's link opened the conversation afresh, and is no one else's", async () => {
    show();
    await ask("Who has the redlines?");
    act(() => root.render(<p>Elsewhere</p>));
    show();
    expect(card()!.textContent).toContain("Priya has the redlines.");
    show({ me: "sam" });
    expect(card()).toBeNull();
    show({ thread: "t1" });
    expect(card()).toBeNull();
  });

  it("says when a message it rests on has been edited or deleted since it was read", async () => {
    show();
    await ask("Who has the redlines?");
    const as = (row: Partial<MessageRow>) => show({ rows: [{ id: "m9", editedAt: null, deletedAt: null, ...row } as MessageRow] });
    as({ editedAt: "2026-12-28T19:00:00Z" });
    expect(card()!.querySelector("a")!.textContent).toBe("Go to the message from Priya Shah, Mon, Dec 28, 2:14 PM");
    as({ editedAt: "2026-12-28T20:00:01Z" });
    expect(card()!.querySelector("a")!.textContent).toBe("Go to the message from Priya Shah, Mon, Dec 28, 2:14 PM (edited since)");
    as({ deletedAt: "2026-12-28T20:00:01Z" });
    expect(card()!.querySelector("a")!.textContent).toContain("(deleted since)");
  });

  it("can be stopped, and tried again", async () => {
    fetched.mockImplementationOnce((_, { signal }) => new Promise((_, no) => signal!.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))));
    show();
    act(() => void api.ask("Who has the redlines?"));
    expect(card()!.textContent).toContain("Reading the conversation…");
    await click("Stop");
    expect(card()!.textContent).toContain("Stopped.");
    await click("Try again");
    expect(card()!.textContent).toContain("Priya has the redlines.");
  });

  it("links the records an answer rests on beside its messages, and keeps it with whoever asked", async () => {
    show();
    const fee = { kind: "agreement" as const, title: "Fee agreement", of: "Matter 2026-0007 Contract dispute", href: "/agreements/7" };
    const points = [{ text: "Priya has the redlines, at $450 per hour.", from: [PRIYA], records: [fee], unsure: ["500"] }, { text: "The rate is $450 per hour.", from: [], records: [fee], unsure: [] }];
    fetched.mockImplementationOnce(async () => says({ status: "answered", points, dropped: 1, since: null }, { share: false, filed: true, notRead: ["Spector didn't read Tidewell's records: they said no to AI use."] }));
    await ask("What do we charge?");
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href="/agreements/7"]')];
    expect(links.map((a) => [a.textContent, a.target])).toEqual([["Fee agreement", "_blank"], ["Fee agreement", "_blank"]]);
    expect(document.querySelectorAll('a[href*="?m=m9"]')).toHaveLength(1);
    expect(card()!.textContent).toContain("Check against where it comes from: 500");
    expect(card()!.textContent).toContain("Spector couldn't show where it comes from.");
    expect(card()!.textContent).toContain("they said no to AI use");
    expect(card()!.textContent).toContain("Spector read the firm's records for this");
    expect(card()!.textContent).toContain("can't be shared");
    expect(card()!.textContent).not.toContain("there may be more");
    expect(button("Share here")).toBeUndefined();
    expect(button("Copy")).toBeDefined();
  });

  it("says each kind of no in words, and offers another try only where it could help", async () => {
    show();
    fetched.mockImplementationOnce(async () => says({ status: "not_said", since: "Mon, Dec 7, 9:00 AM" }, { share: false }));
    await ask("What did the court say?");
    expect(card()!.textContent).toContain("Nobody has said, in the messages Spector read. Name a client or matter,");
    expect(card()!.textContent).toContain("read back to Mon, Dec 7, 9:00 AM");
    expect(button("Share here") ?? button("Copy") ?? button("Try again")).toBeUndefined();
    fetched.mockImplementationOnce(async () => says({ status: "not_said", since: null }, { share: false, filed: true }));
    await ask("What did the court say?");
    expect(card()!.textContent).toContain("The messages and records Spector read don't say.");
    fetched.mockImplementationOnce(async () => Response.json({ error: "This client declined AI use." }, { status: 403 }));
    await ask("Who has it?");
    expect(card()!.textContent).toContain("This client declined AI use.");
    expect(button("Try again")).toBeUndefined();
    fetched.mockImplementationOnce(async () => Promise.reject(new TypeError("offline")));
    await ask("Who has it?");
    expect(card()!.textContent).toContain("Spector couldn't be reached.");
    expect(button("Try again")).toBeTruthy();
  });

  it("shows a summary in its parts, with what to check and what was left out", async () => {
    fetched.mockImplementationOnce(async () =>
      says({ status: "answered", points: [{ text: "The cap is $30,000.", from: [PRIYA], unsure: ["30,000"], part: "open" }], dropped: 2, since: null }),
    );
    show({ thread: "t1" });
    await ask(null);
    expect(sent()).toEqual({ kind: "summary", thread: "t1" });
    const text = card()!.textContent!;
    expect(text).toContain("Summary of this thread");
    expect(text).toContain("Still open");
    expect(text).not.toContain("Decided");
    expect(text).toContain("Check against the messages: 30,000");
    expect(text).toContain("2 points were left out");
  });
});

describe("an answer that was given the firm's records", () => {
  const FILED = { share: false, filed: true };
  const kept = (i: number) => (sent(i).earlier as { kept?: true }[]).map((e) => e.kept ?? false);

  it("can be had from the messages alone instead, which is one to share", async () => {
    show();
    fetched.mockImplementationOnce(async () => says(ANSWERED, FILED));
    await ask("Who has the redlines?");
    expect(button("Share here")).toBeUndefined();
    await click("Answer from the messages only");
    expect(sent(1)).toEqual({ kind: "question", thread: null, question: "Who has the redlines?", namesRecord: false, onlyMessages: true, earlier: [] });
    expect(onDone).toHaveBeenCalledOnce();
    expect(button("Answer from the messages only")).toBeUndefined();
    expect(button("Share here")).toBeDefined();
    // The next question is as free as the first.
    await ask("And by when?");
    expect(sent(2)).not.toHaveProperty("onlyMessages");
  });

  it("still follows what was asked before it, from the messages alone and then from the records too", async () => {
    show();
    await ask("Who has the redlines?");
    fetched.mockImplementation(async () => says(ANSWERED, FILED));
    await ask("What do we charge?");
    await ask("And since when?");
    expect(kept(2)).toEqual([false, true]);
    fetched.mockImplementationOnce(async () => says({ status: "not_said", since: null }));
    await click("Answer from the messages only");
    // The server leaves out the one that was answered from records (spector-route.test.ts).
    expect(sent(3)).toEqual({ ...sent(2), onlyMessages: true });
    await click("Read the firm's records too");
    expect(sent(4)).toEqual(sent(2));
  });

  it("is had again the same way when it's tried again, and says how to have the records read when the messages don't say", async () => {
    show();
    fetched.mockImplementationOnce(async () => says(ANSWERED, FILED));
    await ask("What do we charge?");
    fetched.mockImplementationOnce(async () => new Response("no", { status: 502 }));
    await click("Answer from the messages only");
    fetched.mockImplementationOnce(async () => says({ status: "not_said", since: null }));
    await click("Try again");
    expect(sent(2)).toMatchObject({ question: "What do we charge?", onlyMessages: true });
    expect(card()!.textContent).toContain("Nobody has said, in the messages Spector read.");
    expect(card()!.textContent).not.toContain("Name a client or matter");
    fetched.mockImplementationOnce(async () => says(ANSWERED, FILED));
    await click("Read the firm's records too");
    expect(sent(3)).not.toHaveProperty("onlyMessages");
    expect(button("Answer from the messages only")).toBeDefined();
  });

  it("isn't offered from the messages where that couldn't be shared either", async () => {
    fetched.mockImplementation(async () => says(ANSWERED, FILED));
    show({ canPost: false });
    await ask("What do we charge?");
    expect(button("Answer from the messages only")).toBeUndefined();
    show();
    expect(button("Answer from the messages only")).toBeDefined();
    await act(async () => void (await api.ask("What do we charge @Tidewell?", true)));
    expect(button("Answer from the messages only")).toBeUndefined();
    // It was given no records, and still isn't to share: a message it rests on names one.
    fetched.mockImplementation(async () => says(ANSWERED, { share: false }));
    await ask("Who has the redlines?");
    expect(button("Answer from the messages only")).toBeUndefined();
  });
});

describe("sharing it", () => {
  it("posts it once as your message, says it's Spector's, and closes the card", async () => {
    shareAnswer.mockResolvedValue({ ok: true, data: { id: "new" } });
    show();
    await ask("Who has the redlines?");
    await click("Share here");
    expect(shareAnswer).toHaveBeenCalledOnce();
    const it = shareAnswer.mock.calls[0]![0];
    expect(it).toMatchObject({ channel, thread: null, read, from: ["m9"], typed: { mentions: [] } });
    expect(it.typed.text).toContain("Spector’s answer to “Who has the redlines?”:");
    expect(it.typed.text).toContain(`${location.origin}/messages/${channel}?m=m9`);
    expect(onShared).toHaveBeenCalledWith({ id: "new" });
    expect(card()).toBeNull();
  });

  it("sends the same one when it's tried again, so it can't be posted twice", async () => {
    shareAnswer.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true, data: { id: "new" } });
    show();
    await ask("Who has the redlines?");
    await click("Share here");
    expect(card()!.textContent).toContain("It wasn't shared.");
    await click("Share here");
    expect(shareAnswer.mock.calls[1]![0].clientMsgId).toBe(shareAnswer.mock.calls[0]![0].clientMsgId);
  });

  it("offers to ask again when a message it read has changed", async () => {
    shareAnswer.mockResolvedValue({ ok: false, stale: true, error: "A message Spector read has been edited or deleted since. Ask again before you share it." });
    show();
    await ask("Who has the redlines?");
    await click("Share here");
    expect(button("Share here")).toBeUndefined();
    await click("Ask again");
    expect(fetched).toHaveBeenCalledTimes(2);
    // Without the answer it had: a message that rests on has changed.
    expect(sent(1)).toEqual(sent(0));
    expect(button("Share here")).toBeTruthy();
    expect(card()!.textContent).not.toContain("edited or deleted");
  });

  it("says of an answer that wasn't to share that it wasn't, when the next one follows it", async () => {
    show();
    fetched.mockImplementationOnce(async () => says(ANSWERED, { share: false }));
    await ask("What do they owe?");
    await ask("And by when?");
    await ask("Who told them?");
    expect((sent(1).earlier as { kept?: true }[]).map((e) => e.kept)).toEqual([true]);
    expect((sent(2).earlier as { kept?: true }[]).map((e) => e.kept)).toEqual([true, undefined]);
  });

  it("isn't offered when it rests on a record others may not open, or where you can't post", async () => {
    fetched.mockImplementation(async () => says(ANSWERED, { share: false }));
    show();
    await ask("Who has the redlines?");
    expect(button("Share here")).toBeUndefined();
    expect(card()!.textContent).toContain("so it can't be shared");
    fetched.mockImplementation(async () => says(ANSWERED));
    await ask("Who has the redlines?");
    show({ canPost: false });
    expect(button("Share here")).toBeUndefined();
    expect(button("Copy")).toBeTruthy();
  });
});
