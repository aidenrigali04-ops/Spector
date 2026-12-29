// @vitest-environment jsdom
import type { DocAnswer, DocReading } from "@spector/core/docs";
import { act, Activity, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { ASK_DOC_LABEL, AssistantPanel, EXPLAIN, OPEN_COMMENTS, SELECTION_PROMPTS, SUMMARIZE } from "./assistant-panel";
import { HAND_ON } from "./hand-on";

// The cards of work handed on reach the server's actions only when one is confirmed (hand-on.test.tsx).
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ moveEvent: vi.fn() }));
vi.mock("@/server/chat/change-actions", () => ({ confirmNew: vi.fn(), undoNew: vi.fn() }));

/*
 * Spector beside a document: what it asks the server, what it says of each kind of answer, where a point's links go,
 * and that it's stopped by the person and by leaving. Opening it is the editor's (e2e/docs-ai.spec.ts).
 */

type Props = ComponentProps<typeof AssistantPanel>;
const RENT = { index: 3, label: "4.2", text: "Rent is $14,800 a month, due on the first." };
const answered: DocReading = { status: "answered", points: [{ text: "The rent is $14,800 a month.", from: [RENT], unsure: [] }], dropped: 0 };

const UNSAVED = "Your latest changes aren't saved yet.";
const settle = vi.fn<Props["settle"]>(async () => null);
const onRead = vi.fn();
const onGoTo = vi.fn<Props["onGoTo"]>(() => true);
const onClose = vi.fn();
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const says = (reading: DocAnswer) => Response.json({ reading, revision: 7 });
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
  fetched.mockImplementation(async () => says(answered));
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const show = ({ away = false, ...over }: Partial<Props> & { away?: boolean } = {}) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <Activity mode={away ? "hidden" : "visible"}>
          <AssistantPanel docId="d1" settle={settle} onRead={onRead} onGoTo={onGoTo} asked={1} modal={false} hidden={false} onClose={onClose} {...over} />
        </Activity>
      </TooltipProvider>,
    ),
  );
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => button(name)!.click());
const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (on: Element, init: KeyboardEventInit) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
const ask = async (question: string) => {
  type(question);
  await press(box(), { key: "Enter" });
};
const sent = (n = -1) => JSON.parse(fetched.mock.calls.at(n)![1].body as string) as object;
const text = () => document.querySelector("aside")!.textContent!;

describe("asking about the document", () => {
  it("saves first, sends the question with the ones before it, and links each point to its passage", async () => {
    show();
    expect(document.activeElement).toBe(box());
    expect(box().getAttribute("aria-label")).toBe(ASK_DOC_LABEL);
    await ask("What is the rent?");
    expect(settle.mock.invocationCallOrder[0]).toBeLessThan(fetched.mock.invocationCallOrder[0]!);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/assistant");
    expect(sent()).toEqual({ kind: "question", question: "What is the rent?", earlier: [] });
    expect(box().value).toBe("");
    expect(onRead).toHaveBeenCalledExactlyOnceWith(7);
    expect(text()).toContain("The rent is $14,800 a month.");
    await click("Go to 4.2 Rent is $14,800 a month, due on the first.");
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(RENT);
    await ask("And when is it due?");
    expect(sent()).toEqual({ kind: "question", question: "And when is it due?", earlier: [{ question: "What is the rent?", answer: "The rent is $14,800 a month." }] });
  });

  it("asks for the summary from its suggestion, and leaves what was being typed", async () => {
    show();
    type("What about");
    await click(SUMMARIZE);
    expect(sent()).toEqual({ kind: "summary" });
    expect(box().value).toBe("What about");
  });

  it("sends nothing that isn't saved, nothing empty, and not what a script's word picker takes", async () => {
    settle.mockResolvedValue(UNSAVED);
    show();
    await ask("   ");
    type("賃料");
    await press(box(), { key: "Enter", isComposing: true });
    await press(box(), { key: "Enter", shiftKey: true });
    expect(settle).not.toHaveBeenCalled();
    await press(box(), { key: "Enter" });
    expect(text()).toContain(UNSAVED);
    expect(fetched).not.toHaveBeenCalled();
    settle.mockResolvedValue(null);
    await click("Try again");
    expect(text()).toContain("The rent is $14,800 a month.");
    expect(text()).not.toContain(UNSAVED);
  });

  it("says when the document doesn't say, when a point is left out, and what to check", async () => {
    show();
    fetched.mockResolvedValueOnce(says({ status: "not_in_document" }));
    await ask("Who pays for parking?");
    expect(text()).toContain("The document doesn't say, and neither do the records you can open.");
    expect(button("Try again")).toBeUndefined();
    fetched.mockResolvedValueOnce(says({ status: "answered", points: [{ text: "It is $15,000.", from: [RENT], unsure: ["$15,000"] }], dropped: 2 }));
    await ask("What is the rent?");
    expect(text()).toContain("Check against the text: $15,000");
    expect(text()).toContain("2 points were left out: Spector couldn't show where they come from.");
  });

  it("links a point to the firm's records it rests on, in a new tab, and says what of them wasn't read", async () => {
    show();
    const LETTER = { kind: "agreement" as const, title: "Engagement letter", of: "Matter 2026-0001 Bellhaven", href: "/agreements/a1" };
    const MATTER = { kind: "matter" as const, title: "Matter 2026-0001 Bellhaven", of: "Matter 2026-0001 Bellhaven", href: "/matters/m1" };
    const reading: DocReading = { status: "answered", points: [{ text: "The letter sets $450 an hour; the lease sets the rent.", from: [RENT], records: [LETTER, MATTER], unsure: [] }], dropped: 0 };
    fetched.mockResolvedValueOnce(Response.json({ reading, revision: 7, notRead: ["Invoices couldn't be read right now."] }));
    await ask("What do they pay us?");
    const links = [...document.querySelectorAll<HTMLAnchorElement>("aside a")];
    expect(links.map((a) => [a.getAttribute("href"), a.target, a.getAttribute("aria-label")])).toEqual([
      ["/agreements/a1", "_blank", "Open Engagement letter, Matter 2026-0001 Bellhaven, in a new tab"],
      ["/matters/m1", "_blank", "Open Matter 2026-0001 Bellhaven, in a new tab"],
    ]);
    expect(button("Go to 4.2 Rent is $14,800 a month, due on the first.")).toBeDefined();
    expect(text()).toContain("Invoices couldn't be read right now.");
    // When neither says, what wasn't read still matters.
    fetched.mockResolvedValueOnce(Response.json({ reading: { status: "not_in_document" }, revision: 7, notRead: ["Tasks couldn't be read right now."] }));
    await ask("Who is on it?");
    expect(text()).toContain("neither do the records you can open.Tasks couldn't be read right now.");
  });

  it("asks what's open in the comments where some are, and opens the one an answer rests on in the page", async () => {
    const onOpen = vi.fn();
    const comments = { open: 1, has: (id: string) => id === "0c1", onOpen };
    show({ comments: { ...comments, open: 0 } });
    expect(button(OPEN_COMMENTS)).toBeUndefined();
    show({ comments });
    const record = (id: string) => ({ kind: "comment" as const, title: `Sam's comment ${id}`, of: "Lease", href: `/docs/d1?comment=${id}` });
    fetched.mockResolvedValueOnce(says({ status: "answered", points: [{ text: "The rent is still asked about.", from: [], records: [record("0c1"), record("0c2")], unsure: [] }], dropped: 0 }));
    await click(OPEN_COMMENTS);
    expect(sent()).toMatchObject({ kind: "question", question: OPEN_COMMENTS });
    await click("Sam's comment 0c1");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("0c1");
    expect(onClose).not.toHaveBeenCalled();
    // One the page doesn't have opens like any other record.
    expect([...document.querySelectorAll<HTMLAnchorElement>("aside a")].map((a) => a.getAttribute("href"))).toEqual(["/docs/d1?comment=0c2"]);
    // Over the page, the panel makes way for the thread first.
    show({ comments, modal: true });
    await click("Sam's comment 0c1");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("shows the server's own words when it refuses, and offers to try again when it can't be reached", async () => {
    show();
    fetched.mockResolvedValueOnce(Response.json({ error: "You've reached today's limit for Spector. Try again tomorrow." }, { status: 429 }));
    await ask("What is the rent?");
    expect(text()).toContain("You've reached today's limit for Spector.");
    fetched.mockRejectedValueOnce(new TypeError("offline"));
    await click("Try again");
    expect(text()).toContain("Spector couldn't be reached.");
  });

  it("says when the words a link points to are gone", async () => {
    onGoTo.mockReturnValue(false);
    show();
    await ask("What is the rent?");
    await click("Go to 4.2 Rent is $14,800 a month, due on the first.");
    expect(document.querySelector("[role=alert]")!.textContent).toBe("Those words aren't on this page any more. They may have been edited since Spector read them.");
  });
});

describe("stopping", () => {
  /** An answer that never comes, until it's called off. */
  const waits = () =>
    fetched.mockImplementationOnce((_, init) => new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(new DOMException("", "AbortError")))));

  it("is one button, and says it stopped", async () => {
    show();
    waits();
    await ask("What is the rent?");
    expect(document.querySelector("[aria-busy=true]")!.textContent).toBe("Reading the document…");
    act(() => button("Stop answering")!.focus());
    await click("Stop answering");
    expect(document.activeElement).toBe(box());
    expect(fetched.mock.lastCall![1].signal!.aborted).toBe(true);
    expect(text()).toContain("Stopped.");
    await click("Try again");
    expect(text()).toContain("The rent is $14,800 a month.");
  });

  it("happens on leaving the document, and the page says so when the browser goes back to it", async () => {
    show();
    waits();
    await ask("What is the rent?");
    await act(async () => show({ away: true }));
    expect(fetched.mock.lastCall![1].signal!.aborted).toBe(true);
    show();
    expect(text()).toContain("Stopped.");
  });
});

describe("the keyboard", () => {
  // Each of these goes as it's pressed, and would leave the keyboard on the page behind.
  const pressed = async (name: string) => {
    act(() => button(name)!.focus());
    await click(name);
  };
  it("stays in the panel after a suggestion, Send and Try again", async () => {
    show();
    fetched.mockRejectedValueOnce(new TypeError("offline"));
    await pressed(SUMMARIZE);
    expect(document.activeElement).toBe(box());
    await pressed("Try again");
    expect(document.activeElement).toBe(box());
    type("And the notice?");
    await pressed("Send");
    expect(document.activeElement).toBe(box());
  });

  it("stays in it as the answer takes the Stop button away, and over the page too", async () => {
    show({ modal: true });
    let answer: (response: Response) => void = () => {};
    fetched.mockImplementationOnce(() => new Promise((ok) => (answer = ok)));
    await pressed(SUMMARIZE);
    const panel = document.querySelector("aside")!;
    expect(document.activeElement).toBe(panel);
    act(() => button("Stop answering")!.focus());
    await act(async () => answer(says(answered)));
    expect(document.activeElement).toBe(panel);
  });

  it("gives up a word being written, not the panel, with Escape", async () => {
    show();
    await press(box(), { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("asking about what's selected", () => {
  const WORDS = "Tenant may end the Lease on nine months' notice.";
  const picked = (words: string, how: "explain" | "ask", n: number) => ({ subject: { words, targets: at(words), how, n } });
  const at = (text: string, index = 2) => [{ index, start: 0, end: text.length, text }];
  const settled = () => act(async () => void (await new Promise((done) => setTimeout(done))));
  const about = () => document.querySelector("[data-assistant-about]");

  it("explains it at once, and a later question looks back on it with its words", async () => {
    show(picked(WORDS, "explain", 1));
    await settled();
    expect(sent()).toEqual({ kind: "question", question: EXPLAIN, earlier: [], about: at(WORDS) });
    expect(document.querySelector("blockquote")!.textContent).toBe(WORDS);
    // Shown again, by going back to the page: not asked again.
    show({ ...picked(WORDS, "explain", 1), away: true });
    show(picked(WORDS, "explain", 1));
    await settled();
    expect(fetched).toHaveBeenCalledOnce();
    await ask("Is that usual here?");
    expect(sent()).toEqual({ kind: "question", question: "Is that usual here?", earlier: [{ question: `About "${WORDS}": ${EXPLAIN}`, answer: "The rent is $14,800 a month." }] });
  });

  it("waits for the question when that's what was picked, with suggestions about the selection", async () => {
    show(picked(WORDS, "ask", 1));
    await settled();
    expect(fetched).not.toHaveBeenCalled();
    expect(about()!.textContent).toContain(WORDS);
    expect(button(SUMMARIZE)).toBeUndefined();
    expect(button(SELECTION_PROMPTS[1]!)).toBeDefined();
    await ask("Who can do this?");
    expect(sent()).toMatchObject({ question: "Who can do this?", about: at(WORDS) });
    expect(about()).toBeNull();
    // Taken off, the next is about the document.
    show(picked(WORDS, "ask", 2));
    await settled();
    await click("Ask about the whole document instead");
    await ask("Who are the parties?");
    expect(sent()).not.toHaveProperty("about");
  });

  it("keeps an answer that's on its way, and says when only the first part of a long selection goes", async () => {
    let answer!: (r: Response) => void;
    fetched.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    show();
    await ask("What is the rent?");
    show(picked("word ".repeat(1_000), "explain", 1));
    await settled();
    expect(fetched).toHaveBeenCalledOnce();
    expect(box().value).toBe(EXPLAIN);
    expect(about()!.textContent).toContain("About the first part of");
    await act(async () => answer(says(answered)));
    await press(box(), { key: "Enter" });
    expect((sent() as { about: { text: string }[] }).about.map((t) => t.text.length)).toEqual([4_000]);
  });

  it("tries again about the same words", async () => {
    fetched.mockResolvedValueOnce(Response.json({ error: "Try again." }, { status: 502 }));
    show(picked(WORDS, "explain", 1));
    await settled();
    await click("Try again");
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(sent()).toMatchObject({ question: EXPLAIN, about: at(WORDS) });
  });

  it("keeps what's picked for the next question when an earlier one is tried again", async () => {
    fetched.mockResolvedValueOnce(Response.json({ error: "Try again." }, { status: 502 }));
    show(picked(WORDS, "explain", 1));
    await settled();
    show(picked("The rent is $14,800 a month.", "ask", 2));
    await settled();
    await click("Try again");
    expect(sent()).toMatchObject({ about: at(WORDS) });
    expect(about()!.textContent).toContain("The rent is $14,800 a month.");
  });
});

describe("the panel", () => {
  it("closes with Escape and with its own keys, and starts over on an empty page", async () => {
    show();
    await press(box(), { key: "Escape" });
    await press(box(), { key: "j", code: "KeyJ", ctrlKey: true });
    expect(onClose).toHaveBeenCalledTimes(2);
    await ask("What is the rent?");
    await click("Start over");
    expect(text()).not.toContain("What is the rent?");
    expect(button(SUMMARIZE)).toBeDefined();
  });

  it("covers a narrow window as a dialog: Tab stays in it, and a link closes it to show the text", async () => {
    show({ modal: true });
    const panel = document.querySelector("aside")!;
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(document.activeElement).toBe(panel);
    await ask("What is the rent?");
    const stops = [...panel.querySelectorAll<HTMLElement>("button:not(:disabled), textarea")];
    act(() => stops.at(-1)!.focus());
    await press(stops.at(-1)!, { key: "Tab" });
    expect(document.activeElement).toBe(stops[0]);
    await click("Go to 4.2 Rent is $14,800 a month, due on the first.");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onGoTo).toHaveBeenCalledOnce();
  });

  it("stays open over the page to say a link's words are gone", async () => {
    onGoTo.mockReturnValue(false);
    show({ modal: true });
    await ask("What is the rent?");
    await click("Go to 4.2 Rent is $14,800 a month, due on the first.");
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")!.textContent).toContain("aren't on this page any more");
  });
});

describe("asking for new text or a change", () => {
  const LATE = "Add a late fee clause";
  const write: DocAnswer = { status: "to_do", todo: "write", request: LATE, at: [RENT] };
  const onToDo = vi.fn<NonNullable<Props["onToDo"]>>(() => null);
  beforeEach(() => void onToDo.mockReturnValue(null));

  it("opens it in the document, to read there, and tells a later question what was asked for", async () => {
    fetched.mockImplementation(async () => says(write));
    show({ writes: true, onToDo });
    expect(text()).toContain("Ask for new text or a change too.");
    await ask(LATE);
    expect(onToDo).toHaveBeenCalledExactlyOnceWith(write, null, [], false);
    expect(text()).toContain("Spector is writing it in the document. Read it there first");
    await click("Go to 4.2 Rent is $14,800 a month, due on the first.");
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(RENT);
    await click("Open it again");
    expect(onToDo).toHaveBeenCalledTimes(2);
    expect(onToDo).toHaveBeenLastCalledWith(expect.objectContaining(write), null, [], true);
    await ask("And make it 5%");
    expect(sent()).toMatchObject({ earlier: [{ question: LATE, answer: `Opened in the document, to be written there after 4.2: ${LATE}` }] });
  });

  it("waits to be opened when they've gone back to the text meanwhile", async () => {
    const page = document.body.appendChild(document.createElement("button"));
    fetched.mockImplementation(async () => (page.focus(), says(write)));
    show({ writes: true, onToDo });
    await ask(LATE);
    expect(onToDo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(page);
    expect(text()).toContain("That's new text for the document.");
    await click("Write it");
    expect(onToDo).toHaveBeenCalledOnce();
    expect(text()).toContain("Spector is writing it in the document.");
  });

  it("doesn't take the keyboard from the next question, and opens as the document is by then", async () => {
    fetched.mockImplementation(async () => {
      type("And the not");
      return says(write);
    });
    show({ writes: true, onToDo });
    await ask(LATE);
    expect(onToDo).not.toHaveBeenCalled();
    expect(box().value).toBe("And the not");
    const later = vi.fn(() => null);
    show({ writes: true, onToDo: later });
    await click("Write it");
    expect(later).toHaveBeenCalledOnce();
    expect(onToDo).not.toHaveBeenCalled();
  });

  it("tells a later question what an answer said that nothing backs", async () => {
    fetched.mockImplementation(async () => says({ status: "answered", points: [{ text: "Late fees are often 5%.", from: [RENT], unsure: ["5%"] }], dropped: 0 }));
    show({ writes: true, onToDo });
    await ask("What late fee is usual?");
    await ask("Add that");
    expect(sent()).toMatchObject({ earlier: [{ answer: "Late fees are often 5%.", unsure: ["5%"] }] });
  });

  it("says why it can't be done, and tries again when it can", async () => {
    fetched.mockImplementation(async () => says({ status: "to_do", todo: "change", request: "Make it 45 days", at: [RENT] }));
    onToDo.mockReturnValue("You can't edit this document right now.");
    show({ writes: true, onToDo });
    await ask("Make it 45 days");
    expect(text()).toContain("You can't edit this document right now.");
    onToDo.mockReturnValue(null);
    await click("Make the change");
    expect(text()).toContain("Spector is making the change in the document.");
  });

  it("says so and offers no way in where nothing here can write, a phone for one", async () => {
    fetched.mockImplementation(async () => says({ status: "to_do", todo: "write", request: "Add a late fee clause", at: [RENT] }));
    onToDo.mockReturnValue("On a phone, Spector answers questions here.");
    show({ writes: false, onToDo });
    await ask("Add a late fee clause");
    expect(text()).toContain("On a phone, Spector answers questions here.");
    expect(text()).not.toContain("Write it");
  });

  it("is done to what's selected, and to nothing when no words were found for it", async () => {
    const change: DocAnswer = { status: "to_do", todo: "change", request: "Make it 45 days", at: [] };
    fetched.mockImplementation(async () => says(change));
    const targets = [{ index: 3, start: 0, end: 4, text: "Rent" }];
    show({ writes: true, onToDo, subject: { words: "Rent", targets, how: "ask", n: 1 } });
    await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
    await ask("Make it 45 days");
    expect(onToDo).toHaveBeenCalledExactlyOnceWith(change, targets, [], false);
    await ask("Make the rent 45 days");
    expect(onToDo).toHaveBeenCalledOnce();
    expect(text()).toContain("Spector couldn't tell which words to change.");
    // Come while they were in the text, it waits; its button goes once it's pressed, and the keyboard stays here.
    const page = document.body.appendChild(document.createElement("button"));
    fetched.mockImplementation(async () => (page.focus(), says(change)));
    await ask("Make the term 45 days");
    await click("Make the change");
    expect(document.activeElement).toBe(box());
  });

  it("goes with what's brought in with @, which stays for the next question until it's taken out", async () => {
    fetched.mockImplementation(async (url) => (url.includes("/assistant") ? says(write) : Response.json({ results: { document: [{ id: "d9", label: "Demand letter", detail: null }] } })));
    show({ writes: true, onToDo });
    await click("Bring in a client, matter or document (@)");
    await act(async () => void (await new Promise((done) => setTimeout(done, 30))));
    await act(async () => document.querySelector<HTMLElement>("[role=option]")!.click());
    const brought = [{ kind: "document", id: "d9" }];
    await ask(LATE);
    expect(sent()).toMatchObject({ picks: brought });
    expect(onToDo).toHaveBeenCalledExactlyOnceWith(write, null, [{ ...brought[0], label: "Demand letter" }], false);
    await ask("And the notice?");
    expect(sent()).toMatchObject({ picks: brought });
    await click("Take out Demand letter");
    await ask("And the rent?");
    expect(sent()).not.toHaveProperty("picks");
  });

  it("opens Translate document for a request to translate it, and asks nothing", async () => {
    const onTranslate = vi.fn();
    show({ onTranslate });
    await ask("Translate this into Spanish for the client");
    await ask("Translate this document");
    expect(onTranslate.mock.calls).toEqual([["es"], [null]]);
    expect(fetched).not.toHaveBeenCalled();
    expect(box().value).toBe("");
    // A question about part of it is one, and so is any while Translate document isn't there.
    await ask("What does clause 4 say in Spanish?");
    show({ onTranslate: null });
    await ask("Translate this into Spanish");
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(onTranslate).toHaveBeenCalledTimes(2);
  });
});

describe("work to hand on", () => {
  const ASK = "Make a task for Sam to send the receipts by March 3, 2027";
  const handOn = { title: "Demand letter" };
  const task = {
    kind: "add_task",
    title: "Send the receipts",
    on: { clientId: "c1", matterId: "m1", name: "Harbor lease" },
    assignee: { id: "u2", name: "Sam Reyes" },
    day: "2027-03-03",
    time: null,
    remind: false,
    notes: "",
  };
  const handed = { status: "handed", items: [{ proposal: task, from: [RENT], unsure: [], notes: [] }], cant: [], dropped: 0, people: [{ id: "u1", name: "Dana" }, { id: "u2", name: "Sam Reyes" }] };
  const comes = (reply: object) => Response.json({ handOn: reply, revision: 7 });

  it("goes to its own route and comes back on cards, each with its way to the passage", async () => {
    fetched.mockImplementation(async () => comes(handed));
    show({ handOn });
    await ask(ASK);
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/hand-on");
    expect(sent()).toEqual({ ask: ASK });
    expect(onRead).toHaveBeenCalledExactlyOnceWith(7);
    expect(text()).toContain("Make a task on Harbor lease");
    expect([...document.querySelectorAll("input")].map((i) => i.value)).toEqual(["Send the receipts", "2027-03-03", ""]);
    await click("Go to 4.2 Rent is $14,800 a month, due on the first.");
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith(RENT);
    expect(document.activeElement).toBe(box());
  });

  it("is about what's selected when something is, and is offered on an empty panel only where it's on", async () => {
    fetched.mockImplementation(async () => comes(handed));
    const targets = [{ index: 3, start: 0, end: 4, text: "Rent" }];
    show();
    expect(button(HAND_ON)).toBeUndefined();
    show({ handOn });
    expect(button(HAND_ON)).toBeDefined();
    show({ handOn, subject: { words: "Rent", targets, how: "ask", n: 1 } });
    await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
    await ask("Make a task of this");
    expect(sent()).toEqual({ ask: "Make a task of this", about: targets });
  });

  it("is asked as a question when there was no work in it, once, and tried again as one", async () => {
    fetched.mockImplementation(async (url) => (url.endsWith("/hand-on") ? comes({ status: "not_handed" }) : Response.json({ error: "Spector is busy." }, { status: 503 })));
    show({ handOn });
    await ask(ASK);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/docs/d1/hand-on", "/api/docs/d1/assistant"]);
    expect(sent()).toEqual({ kind: "question", question: ASK, earlier: [] });
    expect(text().split(ASK)).toHaveLength(2);
    fetched.mockImplementation(async () => says(answered));
    await click("Try again");
    expect(fetched.mock.lastCall![0]).toBe("/api/docs/d1/assistant");
    expect(text()).toContain("The rent is $14,800 a month.");
  });

  it("is a question like any other where it's off, and so is a question about work already in the text", async () => {
    show();
    await ask(ASK);
    show({ handOn });
    await ask("What tasks does this leave us?");
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/docs/d1/assistant", "/api/docs/d1/assistant"]);
  });
});
