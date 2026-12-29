// @vitest-environment jsdom
import type { DocReading } from "@spector/core/docs";
import { act, Activity, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { ASK_DOC_LABEL, AssistantPanel, SUMMARIZE } from "./assistant-panel";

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
const says = (reading: DocReading) => Response.json({ reading, revision: 7 });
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
    expect(text()).toContain("The document doesn't say.");
    expect(button("Try again")).toBeUndefined();
    fetched.mockResolvedValueOnce(says({ status: "answered", points: [{ text: "It is $15,000.", from: [RENT], unsure: ["$15,000"] }], dropped: 2 }));
    await ask("What is the rent?");
    expect(text()).toContain("Check against the text: $15,000");
    expect(text()).toContain("2 points were left out: Spector couldn't show where the document says them.");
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
