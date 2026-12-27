// @vitest-environment jsdom
import { act, Activity } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { defaultHours } from "@spector/core";
import { TooltipProvider } from "@/components/ui";
import type { ComposerNames } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";
import type { ConflictHit } from "@/server/crm/conflicts";
import { READS_LIMIT, READS_LIMIT_COPY, type NamedRead } from "@/lib/smart/sent";
import { PICK_LIMIT_COPY } from "../chat-picker";
import { focusComposer } from "../../shell/focus-composer";
import { Composer, type ComposerChat, type ComposerProps } from "../composer";
import { PAUSE, type SmartEditor } from "./editor";
import type { SmartServices } from "./services";

/*
 * The box a member works in, on the real editor: names become chips and go with the question, the button says and does
 * what the sentence asks, an empty chip asks for what is missing, and an @ lists the firm. What a visitor's box does is
 * composer.test.tsx's.
 */

/** The editor on the page: letters go in the way typed ones do. `unseen`: it was given the focus while it was still hidden, where a browser gives none. */
const page = vi.hoisted(() => ({ editor: null as SmartEditor | null, unseen: false }));
vi.mock("./editor", async (load) => {
  const real = await load<typeof import("./editor")>();
  return {
    ...real,
    SmartEditor: class extends real.SmartEditor {
      constructor(...given: ConstructorParameters<typeof real.SmartEditor>) {
        super(...given);
        page.editor = this;
      }
      override focus() {
        page.unseen ||= this.view.dom.closest("[hidden]") !== null;
        super.focus();
      }
    },
  };
});

const BELLHAVEN = { clientId: "k-bell", clientName: "Bellhaven Marine Supply Inc." };
const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "sam", name: "Sam Reyes", detail: "Attorney", member: true },
  { kind: "person", id: "marcus", name: "Marcus Hale", detail: "Primary contact · Bellhaven", ...BELLHAVEN },
  { kind: "client", id: "k-bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "client", id: "k-ridge", name: "Ridgeway Holdings LLC", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: null, number: "2026-0001", ...BELLHAVEN },
  { kind: "matter", id: "m3", name: "Ridgeway acquisition review", detail: null, number: "2026-0003", clientId: "k-ridge", clientName: "Ridgeway Holdings LLC" },
  { kind: "document", id: "lease", name: "Lease amendment", detail: "Edited Dec 20", ...BELLHAVEN },
  { kind: "document", id: "demand", name: "Demand letter", detail: "Edited Dec 19", ...BELLHAVEN },
];
const FIRM: ComposerNames = { entries: ENTRIES, more: false, ordinary: [], timeZone: "America/New_York", connected: [], invoices: true };

const CHATS = {
  current: "55555555-5555-4555-8555-555555555555",
  landlord: "11111111-1111-4111-8111-111111111111",
  trust: "22222222-2222-4222-8222-222222222222",
  memo: "33333333-3333-4333-8333-333333333333",
  old: "44444444-4444-4444-8444-444444444444",
};
const chatRow = (id: string, title: string, day: number, matter: string | null = null, archived = false) => ({ id, title, updatedAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`, archived, matter: matter ? { id: `m-${id}`, name: matter } : null });
const OPEN_CHATS = [
  chatRow(CHATS.current, "Landing page wording", 9),
  chatRow(CHATS.landlord, "Landlord agreement", 8, "Bellhaven lease"),
  chatRow(CHATS.trust, "Grantor trust question", 7),
  chatRow(CHATS.memo, "Notice and cure", 6),
];
const ARCHIVED_CHATS = [chatRow(CHATS.old, "Old landmark filing", 1, null, true)];

const LEASE_TEXT = { id: "lease", title: "Lease amendment", text: "1. Term. See 550 U.S. 544.", words: 6, parts: [] };
const HIT = { kind: "client", id: "k-bell", name: "Bellhaven Marine Supply Inc.", matter: null } as unknown as ConflictHit;

let root: Root | undefined;
let asked: string[] = [];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  // Nothing has a place in jsdom; the editor asks for the caret's.
  Range.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  // A Wednesday, ten in the morning in New York.
  vi.setSystemTime(new Date("2026-12-23T15:00:00Z"));
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return url.startsWith("/api/chats") ? Response.json({ chats: url.includes("archived=1") ? ARCHIVED_CHATS : OPEN_CHATS }) : new Response(null, { status: 404 });
    }),
  );
  // Nothing moves: a sentence the box writes is there at once.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: /reduced-motion/.test(query), media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  page.editor = null;
  page.unseen = false;
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Stubbed = { [K in keyof SmartServices]: SmartServices[K] extends (...given: never[]) => unknown ? Mock<SmartServices[K]> : SmartServices[K] };
const services = (over: Partial<Stubbed> = {}): Stubbed => ({
  names: FIRM,
  settled: true,
  search: vi.fn<SmartServices["search"]>(async () => []),
  document: vi.fn<SmartServices["document"]>(async (id) => (id === "lease" ? LEASE_TEXT : null)),
  day: vi.fn<SmartServices["day"]>(async () => null),
  conflicts: vi.fn<SmartServices["conflicts"]>(async () => []),
  open: vi.fn<SmartServices["open"]>(),
  ...over,
});

async function mount(chat: Partial<ComposerChat> = {}, props: Partial<ComposerProps> = {}, smart: Stubbed | null = services()) {
  const onAsk = vi.fn<ComposerChat["onAsk"]>(async () => true);
  const onStart = vi.fn<ComposerProps["onStart"]>(async () => true);
  const onStartAgreement = vi.fn<NonNullable<ComposerChat["onStartAgreement"]>>();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Composer onStart={onStart} starting={false} running={false} onStop={() => undefined} chat={{ onAsk, onStartAgreement, smart: smart ?? undefined, ...chat }} {...props} />
      </TooltipProvider>,
    ),
  );
  await act(async () => {
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  });
  if (smart) act(() => page.editor!.focus());
  return { onAsk, onStart, onStartAgreement, smart: smart! };
}

const wait = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** Writes a sentence word by word, then stops for as long as someone does who has finished. */
async function say(text: string, r: { rest?: boolean } = {}) {
  for (const word of text.match(/\s|\S+/g)!) act(() => page.editor!.view.dispatch(page.editor!.view.state.tr.insertText(word)));
  await wait(r.rest === false ? 0 : PAUSE);
}
async function press(key: string, on: Element = page.editor!.view.dom, more: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  act(() => void on.dispatchEvent(event));
  await wait();
  return event;
}
async function paste(text: string) {
  const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { files: [], getData: (type: string) => (type === "text/plain" || type === "text" ? text : "") } });
  act(() => void page.editor!.view.dom.dispatchEvent(event));
  await wait(PAUSE);
}
async function click(el: Element | undefined | null) {
  if (!el) throw new Error("Nothing to press there");
  act(() => (el as HTMLElement).click());
  await wait();
}

const said = () => page.editor!.view.dom.textContent;
const chips = () => page.editor!.sentence.chips.map(({ chip }) => chip.label);
const send = () => document.querySelector<HTMLButtonElement>("button[type=submit]")!;
const list = (name: string) => document.querySelector<HTMLElement>(`[role=listbox][aria-label="${name}"]`);
const options = () => [...document.querySelectorAll<HTMLElement>("[role=listbox] [role=option]")];
const inFront = () => options().findIndex((o) => o.getAttribute("aria-selected") === "true");
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name);
/** By its name: the calendar's logo has the day in it. */
const tile = (name: string) => [...document.querySelectorAll<HTMLElement>('section[aria-label="What Spector can do"] button')].find((b) => [...b.querySelectorAll("span")].some((s) => s.textContent === name));
/** The box's plus, and the things under one of its headings (Ask, Check, Write, Do) once it is open. */
const plus = () => document.querySelector<HTMLElement>("[data-testid=composer-plus]")!;
const under = (heading: string) => [...document.querySelectorAll<HTMLElement>(`[role=group][aria-label="${heading}"] [data-fn]`)];
/** The heading the words are read under: the page of tiles in front. */
const heading = () => document.querySelector('section[aria-label="What Spector can do"] ul:not([inert])')!.getAttribute("aria-label")!;
const ghost = () => document.querySelector<HTMLElement>(".smart-ghost");
const alert = () => document.querySelector("[role=alert]")!.textContent;
const status = () => document.querySelector("[data-testid=composer-status]")!.textContent;
/** What stands above the text: the documents the next question reads too. */
const kept = () => [...document.querySelectorAll("[data-testid=context-chips] li")].map((li) => li.textContent);

describe("the text", () => {
  it("can be typed in before the editor comes, and what was there is read when it has", async () => {
    await mount({}, { initialText: "Email Sam about the lease amendment" });
    expect(document.querySelector("textarea")).toBeNull();
    await wait(PAUSE);
    expect(chips()).toEqual(["Email", "Sam Reyes", "Lease amendment"]);
  });

  it("words typed before the page was ready are in the box, and typing goes on where it was", async () => {
    const box = (
      <TooltipProvider>
        <Composer onStart={async () => true} starting={false} running={false} onStop={() => undefined} chat={{ onAsk: async () => true, smart: services() }} />
      </TooltipProvider>
    );
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(box);
    // The page is there to type in; nothing is listening yet.
    const field = host.querySelector("textarea")!;
    field.focus();
    field.value = "Email Sam ab";
    field.setSelectionRange(12, 12);
    await act(async () => {
      root = hydrateRoot(host, box);
      await vi.dynamicImportSettled();
      await vi.advanceTimersByTimeAsync(0);
    });
    // What is finished is read, and the word they were in the middle of is still theirs.
    expect(said()).toBe("Email Sam Reyes ab");
    expect(document.activeElement).toBe(page.editor!.view.dom);
    expect(page.unseen).toBe(false);
    await say("out the lease amendment");
    expect(chips()).toEqual(["Email", "Sam Reyes", "Lease amendment"]);
    expect(said()).toBe("Email Sam Reyes about the Lease amendment");
  });

  /** The page as the server sends it, before anything of ours has run in it. */
  function drawn(smart: Stubbed, props: Partial<ComposerProps> = {}) {
    const onAsk = vi.fn<ComposerChat["onAsk"]>(async () => true);
    const box = (by: Stubbed) => (
      <TooltipProvider>
        <Composer onStart={async () => true} starting={false} running={false} onStop={() => undefined} chat={{ onAsk, smart: by }} {...props} />
      </TooltipProvider>
    );
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(box(smart));
    // React's own few lines, which keep a press on Send until the page is live. They came with the page.
    for (const script of host.querySelectorAll("script")) window.eval(script.textContent!);
    const wake = () =>
      act(async () => {
        root = hydrateRoot(host, box(smart));
        await vi.dynamicImportSettled();
        await vi.advanceTimersByTimeAsync(0);
      });
    const have = (by: Stubbed) => act(async () => root!.render(box(by)));
    return { onAsk, host, wake, have };
  }

  it("Send pressed before the page was ready goes once, as soon as the names are here to read it with", async () => {
    const { onAsk, wake, have } = drawn(services({ names: null, settled: false }), { initialText: "Email Sam about the lease amendment" });
    act(() => send().click());
    await wake();
    await wait(PAUSE);
    expect(onAsk).not.toHaveBeenCalled();
    await have(services());
    await wait(PAUSE);
    expect(onAsk).toHaveBeenCalledOnce();
    expect(onAsk.mock.lastCall![0]).toMatchObject({
      text: "Email Sam Reyes about the Lease amendment",
      reads: [{ id: "lease", name: "Lease amendment", part: null }],
      writes: true,
    });
    expect(said()).toBe("");
    // The next one is a press like any other.
    await say("What is a tort?");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledTimes(2);
  });

  it("words the page came with can't be typed in before it's ready, since React would put them back; an empty box can", async () => {
    const { host, wake } = drawn(services(), { initialText: "Email Sam" });
    expect(host.querySelector("textarea")!.readOnly).toBe(true);
    await wake();
    await say(" about the lease amendment");
    expect(said()).toBe("Email Sam Reyes about the Lease amendment");
    act(() => root!.unmount());
    expect(drawn(services()).host.querySelector("textarea")!.readOnly).toBe(false);
  });

  it("still asks, with nothing to read names with: a plain field, and only what works without them", async () => {
    const { onAsk } = await mount({}, { firstRun: true }, null);
    const area = document.querySelector("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Email Sam Reyes");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await wait(PAUSE);
    expect(ghost()).toBeNull();
    expect(button("Add a name, file or date")).toBeUndefined();
    expect(tile("Conflicts")).toBeUndefined();
    expect(tile("Event")).toBeUndefined();
    await press("Enter", area);
    expect(onAsk).toHaveBeenCalledWith({ text: "Email Sam Reyes", mode: "quick", document: null, matterId: null, writes: true }, { kind: "unfiled" });
    expect(area.value).toBe("");
  });
});

/** An email someone wrote, with the firm's own names all through it. */
const MAIL =
  "Hello,\n\nMarcus Hale called on Friday about the lease amendment and the demand letter. He says Bellhaven will pay what it owes by January 5, and that Sam Reyes agreed to it on the phone. Could you look at what he sent and tell me whether that holds?\n\nThanks";

describe("a page that is left and shown again", () => {
  /** The box on a page the app keeps while another is in front of it. */
  async function keep(props: Partial<ComposerProps> = {}, smart = services()) {
    const onAsk = vi.fn<ComposerChat["onAsk"]>(async () => true);
    root = createRoot(document.body.appendChild(document.createElement("div")));
    const show = async (mode: "visible" | "hidden") => {
      act(() =>
        root!.render(
          <Activity mode={mode}>
            <div data-composer-dock="">
              <TooltipProvider>
                <Composer onStart={async () => true} starting={false} running={false} onStop={() => undefined} chat={{ onAsk, smart }} {...props} />
              </TooltipProvider>
            </div>
          </Activity>,
        ),
      );
      await act(async () => {
        await vi.dynamicImportSettled();
        await vi.advanceTimersByTimeAsync(50);
      });
    };
    await show("visible");
    act(() => page.editor!.focus());
    /** Somewhere else, and back. */
    const away = async () => {
      const before = page.editor;
      await show("hidden");
      await show("visible");
      expect(page.editor).not.toBe(before);
    };
    return { onAsk, smart, away };
  }

  it("has the sentence with its chips, and typing goes on where it was", async () => {
    const { onAsk, away } = await keep();
    await say("What does the lease amendment say about rent");
    act(() => page.editor!.select(4));
    await away();
    expect(chips()).toEqual(["Lease amendment"]);
    expect(document.querySelectorAll(".ProseMirror")).toHaveLength(1);
    // "New chat" and "/" put the keyboard in the box: where the caret was, not before the first word.
    act(() => void focusComposer());
    expect(document.activeElement).toBe(page.editor!.view.dom);
    expect(page.editor!.caret).toEqual({ from: 4, to: 4, chip: null });
    act(() => page.editor!.select(page.editor!.sentence.scan.length));
    await away();
    act(() => void focusComposer());
    await say(" in March?");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: "What does the Lease amendment say about rent in March?" }), { kind: "unfiled" });
  });

  it("still has the words left as words, what was pasted, and Undo", async () => {
    const { onAsk, away } = await keep();
    await say("Is this right about Sam");
    await press("Backspace");
    expect(chips()).toEqual([]);
    await say("? ");
    await paste(MAIL);
    expect(chips()).toEqual([]);
    await away();
    await wait(PAUSE);
    expect(chips()).toEqual([]);
    expect(send().textContent).toBe("Ask");
    await press("z", page.editor!.view.dom, { ctrlKey: true });
    expect(said()).toBe("Is this right about Sam? ");
    await press("Z", page.editor!.view.dom, { ctrlKey: true, shiftKey: true });
    await press("Enter");
    // Not one of the names in it was taken for something to read or to file under.
    expect(onAsk).toHaveBeenCalledExactlyOnceWith({ text: `Is this right about Sam? ${MAIL}`, mode: "quick", document: null, matterId: null }, { kind: "unfiled" });
  });

  it("a sentence the box was still writing out is all there", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    const { away } = await keep({ firstRun: true });
    await click(tile("Message"));
    await wait(60);
    expect(flat().length).toBeLessThan("Write a message to ".length);
    await away();
    expect(flat()).toBe("Write a message to ");
    // And it is still the box's own: the next tile changes it.
    await click(tile("Event"));
    await wait(3_000);
    expect(flat()).toBe("Schedule a call with ");
  });
});

describe("a sentence the box writes out", () => {
  // Letter by letter, as it is where motion is wanted.
  beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })));
  const example = (says: RegExp) => [...document.querySelectorAll<HTMLElement>('section[aria-label="Sentences to try"] button')].find((b) => says.test(b.textContent!));

  it("is whole before any key does anything to it, and is written once", async () => {
    await mount({}, { firstRun: true });
    await click(example(/^Email/));
    await wait(100);
    const begun = flat();
    expect(begun.length).toBeGreaterThan(0);
    await press("End");
    expect(flat()).toBe("Email Marcus Hale about the lease amendment");
    // The last name is finished when they stop, as it is when they type it.
    await wait(3_000);
    expect(flat()).toBe("Email Marcus Hale about the Lease amendment");
    expect(chips()).toEqual(["Email", "Marcus Hale", "Lease amendment"]);
  });

  it("goes out whole when Enter or Send comes halfway, once", async () => {
    for (const go of [() => press("Enter"), () => click(send())]) {
      const { onAsk } = await mount({}, { firstRun: true });
      await click(example(/^Email/));
      await wait(200);
      await go();
      expect(onAsk).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: expect.stringMatching(/^Email Marcus Hale about the \w+ \w+$/) }), expect.anything());
      await wait(3_000);
      expect(said()).toBe("");
      act(() => root!.unmount());
      document.body.replaceChildren();
    }
  });

  it("an example is read for itself, whatever was held for other words", async () => {
    await mount({}, { firstRun: true });
    await click(tile("Research"));
    await click(example(/^Email/));
    await wait(3_000 + PAUSE);
    expect(send().textContent).toBe("Write email");
    expect(button("Mode: Auto, Quick")).toBeDefined();
  });

  it("the @ button adds to the whole of it", async () => {
    await mount({}, { firstRun: true });
    await click(tile("Message"));
    await wait(60);
    await click(button("Add a name, file or date"));
    expect(flat()).toBe("Write a message to @");
    expect(options().length).toBeGreaterThan(0);
    await wait(3_000);
    expect(flat()).toBe("Write a message to @");
  });
});

describe("sending", () => {
  it("a question with no names in it goes as it always did", async () => {
    const { onAsk } = await mount();
    await say("What is a tort?");
    expect(send().textContent).toBe("Ask");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledExactlyOnceWith({ text: "What is a tort?", mode: "quick", document: null, matterId: null }, { kind: "unfiled" });
    expect(said()).toBe("");
  });

  it("names go with it by place, and a new chat is filed on the matter it names", async () => {
    const { onAsk } = await mount({}, { firstRun: true });
    await say("What is due on the Bellhaven contract dispute?");
    await press("Enter");
    const [ask, scope] = onAsk.mock.lastCall!;
    expect(ask).toEqual({
      text: "What is due on the Bellhaven contract dispute?",
      mode: "quick",
      document: null,
      matterId: null,
      chips: [{ kind: "matter", id: "m1", label: "Bellhaven contract dispute", date: null, time: null, part: null, at: 19 }],
    });
    expect(scope).toEqual({ kind: "matter", matter: { id: "m1", name: "Bellhaven contract dispute" }, clientId: "k-bell" });
  });

  it("a chat stays on its own matter, whoever is named in it", async () => {
    const { onAsk } = await mount({ reads: true, matter: { id: "m1", name: "Bellhaven contract dispute", locked: true, clientId: "k-bell" } });
    await say("Is Ridgeway Holdings a party?");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ matterId: "m1" }), { kind: "matter", matter: { id: "m1", name: "Bellhaven contract dispute" }, clientId: "k-bell" });
  });

  it("keeps the words when it couldn't be sent", async () => {
    const { onAsk } = await mount();
    onAsk.mockResolvedValue(false);
    await say("Email Sam ");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledOnce();
    expect(chips()).toEqual(["Email", "Sam Reyes"]);
  });

  it("Up brings the last sentence back with its chips", async () => {
    await mount();
    await say("Email Sam now");
    await press("Enter");
    expect(said()).toBe("");
    await press("ArrowUp");
    expect(chips()).toEqual(["Email", "Sam Reyes"]);
  });

  it("Up brings back what was pasted as pasted, and the words left as words", async () => {
    const { onAsk } = await mount();
    await say("Ask Sam if this is right: ");
    act(() => page.editor!.select(5));
    await press("Backspace");
    act(() => page.editor!.select(page.editor!.sentence.scan.length));
    await paste(MAIL);
    await press("Enter");
    await press("ArrowUp");
    await say(" Be brief.");
    expect(chips()).toEqual([]);
    await press("Enter");
    expect(onAsk).toHaveBeenLastCalledWith({ text: `Ask Sam if this is right: ${MAIL} Be brief.`, mode: "quick", document: null, matterId: null }, { kind: "unfiled" });
  });

  it("'the lease' with a document here is that one, not a client's", async () => {
    const { onAsk } = await mount({ reads: true, initialDocument: { name: "Lease amendment, signed.pdf", text: "The lease." } });
    await say("Does the lease amendment say who pays?");
    expect(chips()).toEqual([]);
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toMatchObject({ document: { name: "Lease amendment, signed.pdf" } });
    expect(onAsk.mock.lastCall![0]).not.toHaveProperty("reads");
  });

  it("research goes with its jurisdiction at Thorough, and the next question is a plain one", async () => {
    const { onAsk } = await mount();
    await say("Research whether a 2-year non-solicit is enforceable");
    expect(send().textContent).toBe("Start research");
    const pill = button("Jurisdiction")!;
    act(() => pill.focus());
    await press("Enter", pill);
    await click([...document.querySelectorAll('[role="menuitemradio"]')].find((i) => i.textContent === "California"));
    expect(button("Jurisdiction: California")).toBeDefined();
    act(() => page.editor!.focus());
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(
      { text: "Research whether a 2-year non-solicit is enforceable", mode: "thorough", document: null, matterId: null, focus: { kind: "research", jurisdiction: "California" } },
      { kind: "unfiled" },
    );
    expect(send().textContent).toBe("Ask");
    expect(button("Mode: Auto, Quick")).toBeDefined();
  });

  it("checks a document the sentence names, and says so when it can't be opened", async () => {
    const { onStart, onAsk } = await mount();
    await say("Check the citations in the lease amendment");
    expect(send().textContent).toBe("Check citations");
    await press("Enter");
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ name: "Lease amendment", text: LEASE_TEXT.text, mode: "quick" });
    expect(said()).toBe("");
    await say("Check the citations in the demand letter");
    await press("Enter");
    expect(alert()).toBe("Couldn’t open Demand letter. Try again, or attach it as a file.");
    expect(chips()).toEqual(["Demand letter"]);
    expect(onStart).toHaveBeenCalledOnce();
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("a document it names is read with it, and stays for the next question until it's taken out", async () => {
    const { onAsk } = await mount({ reads: true });
    const lease: NamedRead = { id: "lease", name: "Lease amendment", part: null };
    const demand: NamedRead = { id: "demand", name: "Demand letter", part: null };
    await say("What is the rent in the lease amendment?");
    expect(status()).toBe("Reads Lease amendment · Quick");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toMatchObject({ text: "What is the rent in the Lease amendment?", reads: [lease], chips: [{ kind: "document", id: "lease" }] });
    expect(kept()).toEqual(["Lease amendment"]);
    // The next one says it reads it again, and does: with whatever else it names.
    await say("Does the demand letter say so too?");
    expect(status()).toBe("Reads Lease amendment, Demand letter · Quick");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toMatchObject({ reads: [lease, demand] });
    expect(kept()).toEqual(["Lease amendment", "Demand letter"]);
    await click(button("Remove Lease amendment"));
    await say("Who signed it?");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toEqual({ text: "Who signed it?", mode: "quick", document: null, matterId: null, reads: [demand] });
  });

  it("a message or a letter is written from the documents it names, and they stay for what comes next", async () => {
    const lease: NamedRead = { id: "lease", name: "Lease amendment", part: null };
    const { onAsk } = await mount({ reads: true });
    await say("Email Marcus Hale about the lease amendment");
    expect(status()).toBe("Writes from what you type and Lease amendment · Quick");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toMatchObject({ writes: true, reads: [lease], chips: [{ kind: "app" }, { id: "marcus" }, { id: "lease" }] });
    expect(kept()).toEqual(["Lease amendment"]);
    // The words after it are only words: what they change is the server's to see.
    await say("Make it shorter");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toEqual({ text: "Make it shorter", mode: "quick", document: null, matterId: null, reads: [lease] });
  });

  it("a letter is written from the file attached with it, and one with none from the words alone", async () => {
    const { onAsk } = await mount({ initialDocument: { name: "brief.pdf", text: "The brief." } });
    await say("Draft a letter to the landlord");
    expect(status()).toBe("Writes from what you type and brief.pdf · Quick");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).toMatchObject({ document: { name: "brief.pdf" }, writes: true });
    const plain = await mount();
    await say("Draft a letter to the landlord");
    await press("Enter");
    expect(plain.onAsk.mock.lastCall![0]).toEqual({ text: "Draft a letter to the landlord", mode: "quick", document: null, matterId: null, writes: true });
  });

  it("a privileged document kept from the last question is pointed out before the other side is written to, and let go in one press", async () => {
    const entries = ENTRIES.map((e): NameEntry => (e.id === "demand" ? { ...e, privileged: true } : e.id === "marcus" ? { ...e, opposed: { role: "Opposing counsel", matter: "Bellhaven contract dispute" } } : e));
    const { onAsk } = await mount({ reads: true, initialReads: [{ id: "demand", name: "Demand letter", part: null }] }, {}, services({ names: { ...FIRM, entries } }));
    await say("Email Marcus Hale about the new dates");
    expect(document.body.textContent).toContain("Demand letter is marked privileged, and Marcus Hale is opposing counsel in Bellhaven contract dispute.");
    await click(button("Leave it out"));
    expect(kept()).toEqual([]);
    expect(document.body.textContent).not.toContain("marked privileged");
    await press("Enter");
    expect(onAsk.mock.lastCall![0]).not.toHaveProperty("reads");
  });

  it("more documents than a question reads are said, with the words kept", async () => {
    const exhibits = Array.from({ length: READS_LIMIT + 1 }, (_, i): NameEntry => ({ kind: "document", id: `x${i}`, name: `Exhibit ${"ABCDEF"[i]}`, detail: null }));
    const { onAsk } = await mount({}, {}, services({ names: { ...FIRM, entries: [...ENTRIES, ...exhibits] } }));
    await say(`Compare ${exhibits.map((e) => e.name).join(", ")}`);
    expect(chips()).toHaveLength(READS_LIMIT + 1);
    await press("Enter");
    expect(alert()).toBe(READS_LIMIT_COPY);
    expect(onAsk).not.toHaveBeenCalled();
    expect(chips()).toHaveLength(READS_LIMIT + 1);
  });

  it("a next prompt follows from the last answer: it reads what that one read", async () => {
    const lease: NamedRead = { id: "lease", name: "Lease amendment", part: null };
    const { onAsk } = await mount({ reads: true, initialReads: [lease], prompt: { key: 1, text: "Who pays for repairs?" } });
    expect(onAsk).toHaveBeenCalledExactlyOnceWith({ text: "Who pays for repairs?", mode: "quick", document: null, matterId: null, reads: [lease] }, { kind: "unfiled" });
    expect(kept()).toEqual(["Lease amendment"]);
    // One that asks for a letter gets a letter, as it would typed.
    const next = await mount({ reads: true, initialReads: [lease], prompt: { key: 2, text: "Draft a letter to the landlord about the repairs" } });
    expect(next.onAsk.mock.lastCall![0]).toMatchObject({ reads: [lease], writes: true });
  });

  it("a check with nothing else to check reads the document the last question read", async () => {
    const { onStart } = await mount({ reads: true, initialReads: [{ id: "lease", name: "Lease amendment", part: null }] });
    await say("/cite-check");
    await press("Enter");
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ name: "Lease amendment", text: LEASE_TEXT.text, mode: "quick" });
  });

  it("starts an agreement for who it names, and sends nothing", async () => {
    const { onStartAgreement, onAsk } = await mount();
    await say("Prepare an NDA for Marcus Hale");
    expect(send().textContent).toBe("Prepare agreement");
    await press("Enter");
    expect(onStartAgreement).toHaveBeenCalledExactlyOnceWith({ client: { id: "k-bell", name: "Bellhaven Marine Supply Inc." }, matter: null, person: "marcus", asks: "Prepare an NDA for Marcus Hale" });
    expect(onAsk).not.toHaveBeenCalled();
    expect(said()).toContain("Prepare an NDA");
  });

  it("opens an invoice and an event with the sentence filled in", async () => {
    const { smart } = await mount();
    await say("Bill Ridgeway Holdings for unbilled time");
    await press("Enter");
    expect(smart.open).toHaveBeenLastCalledWith("/invoices/new?matter=m3");
    act(() => page.editor!.select(0, page.editor!.sentence.scan.length));
    await say("Call Sam tomorrow at 2pm");
    expect(send().textContent).toBe("Book it");
    await press("Enter");
    const opened = new URL(smart.open.mock.lastCall![0], "https://x.test");
    expect(opened.pathname).toBe("/calendar/event/new");
    expect(Object.fromEntries(opened.searchParams)).toMatchObject({ start: "2026-12-24T19:00:00.000Z", title: "Call with Sam Reyes", guest: "sam" });
  });

  it("a time is this computer's until the calendar's own clock is known", async () => {
    const at = (href: string) => new URL(href, "https://x.test").searchParams.get("start");
    const { smart } = await mount({}, {}, services({ names: null, settled: false }));
    await say("Schedule a call tomorrow at 2pm");
    await press("Enter");
    const now = new Date();
    expect(at(smart.open.mock.lastCall![0])).toBe(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 14).toISOString());
  });

  it("looks up every name a conflict check gives", async () => {
    const { smart } = await mount();
    await say("Check for conflicts with Jordan Pike, Coastline Freight LLC and Elena Voss");
    await press("Enter");
    expect(smart.conflicts).toHaveBeenLastCalledWith("Jordan Pike, Coastline Freight LLC and Elena Voss");
  });

  it("looks a name up for conflicts under the box, and again when the search failed", async () => {
    const { smart, onAsk } = await mount();
    smart.conflicts.mockResolvedValueOnce(null).mockResolvedValueOnce([HIT]);
    await say("Check for conflicts with Coastline Freight");
    await press("Enter");
    expect(smart.conflicts).toHaveBeenLastCalledWith("Coastline Freight");
    const results = () => document.querySelector('section[aria-label="Conflicts with Coastline Freight"]');
    expect(results()!.textContent).toContain("The conflict check didn’t run.");
    await click(button("Try again"));
    expect(results()!.textContent).toContain("1 possible conflict");
    expect(onAsk).not.toHaveBeenCalled();
    // Another sentence: they're about nothing in it.
    act(() => page.editor!.select(0, page.editor!.sentence.scan.length));
    await say("What is a tort?");
    expect(results()).toBeNull();
  });
});

describe("what is missing", () => {
  it("is asked for once they stop, Tab opens the list, and a name answers it", async () => {
    await mount();
    await say("Write a message", { rest: false });
    expect(ghost()).toBeNull();
    await wait(PAUSE);
    expect(ghost()!.textContent).toBe("who?");
    await press("Tab");
    expect(list("Who?")).not.toBeNull();
    // Everyone but the person typing comes first.
    expect(options()[0]!.textContent).toContain("Sam Reyes");
    await press("Enter");
    expect(flat()).toBe("Write a message to Sam Reyes ");
    await wait(PAUSE);
    expect(ghost()).toBeNull();
  });

  it("can be left out: Esc, and the sentence goes as it is", async () => {
    const { onAsk } = await mount();
    await say("Write a message");
    await press("Escape");
    expect(ghost()).toBeNull();
    await say(" about the filing");
    expect(ghost()).toBeNull();
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ text: "Write a message about the filing" }), { kind: "unfiled" });
  });

  it("opens the list from Send where nothing can be done without it, and gives the words back if it's closed", async () => {
    const { onAsk } = await mount();
    await say("Review the");
    expect(send().textContent).toBe("Choose a file");
    await click(send());
    expect(list("Which file?")).not.toBeNull();
    expect(options().at(-1)!.textContent).toContain("Attach a file");
    await press("Escape");
    expect(list("Which file?")).toBeNull();
    expect(flat()).toBe("Review the");
    expect(onAsk).not.toHaveBeenCalled();
    // Without one it is a question, and says so.
    expect(ghost()).toBeNull();
    expect(send().textContent).toBe("Ask");
    await say(" clause you wrote");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ text: "Review the clause you wrote" }), { kind: "unfiled" });
  });

  it("in a chat, 'review this' may be about what was said, and goes without a file", async () => {
    const { onAsk } = await mount({ reads: true });
    await say("Review this for deadlines");
    expect(ghost()!.textContent).toBe("which file?");
    expect(send().textContent).toBe("Review file");
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ text: "Review this for deadlines" }), { kind: "unfiled" });
  });

  it("a chip being changed is given back by Esc, whatever was typed to find another", async () => {
    await mount();
    await say("Review the lease amendment");
    expect(chips()).toEqual(["Lease amendment"]);
    await click(document.querySelector(".smart-chip"));
    await click(button("Choose another file"));
    expect(list("Which file?") ?? options()[0]).toBeTruthy();
    await say("dem");
    expect(options()[0]!.textContent).toContain("Demand letter");
    await press("Escape");
    expect(chips()).toEqual(["Lease amendment"]);
    expect(flat()).toBe("Review the Lease amendment");
    // And another one, when that is what they choose.
    await click(document.querySelector(".smart-chip"));
    await click(button("Choose another file"));
    await say("dem");
    await press("Enter");
    expect(chips()).toEqual(["Demand letter"]);
  });

  it("opens the file picker from the list, with the words as they were", async () => {
    await mount();
    await say("Review ");
    await click(send());
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const picker = vi.spyOn(input, "click").mockImplementation(() => {});
    await click(options().at(-1));
    expect(picker).toHaveBeenCalledOnce();
    expect(flat()).toBe("Review ");
    Object.defineProperty(input, "files", { value: [new File(["x"], "lease.pdf", { type: "application/pdf" })], configurable: true });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(document.querySelector('[data-testid="context-chips"]')!.textContent).toContain("lease.pdf");
    expect(send().textContent).toBe("Review file");
  });

  it("offers the rest of a name, and Tab or the right arrow takes it", async () => {
    await mount();
    await say("Reply to mar", { rest: false });
    expect(document.querySelector(".smart-rest")!.textContent).toContain("cus Hale");
    await press("Tab");
    expect(chips()).toEqual(["Marcus Hale"]);
    // A mark goes to the name, not after the space.
    await press(",");
    expect(flat()).toBe("Reply to Marcus Hale,");
  });
});

/** The sentence as it reads. */
const flat = () => page.editor!.sentence.scan.replace(/\uFFFC/g, () => "\u0000").split("\u0000").reduce((all, text, i) => all + page.editor!.sentence.chips[i - 1]!.chip.label + text);

describe("the @ list", () => {
  const recall = { chatId: CHATS.current };

  it("finds a chat by the start of any of its words, with its day and matter, and says which is in front", async () => {
    await mount({ recall });
    await say("Use @land");
    // "Landlord agreement" and "Old landmark filing", never the chat it is typed in ("Landing page wording").
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Landlord agreement"), expect.stringContaining("Old landmark filing")]);
    expect(options()[0]!.textContent).toContain("Dec 8 · Bellhaven lease");
    expect(options()[1]!.textContent).toContain("Archived");
    expect(asked).toContain("/api/chats?limit=50&archived=1");
    expect(page.editor!.view.dom.getAttribute("aria-activedescendant")).toBe(options()[0]!.id);
    expect(page.editor!.view.dom.getAttribute("aria-expanded")).toBe("true");
  });

  it("an @ inside a word is not one", async () => {
    await mount({ recall });
    await say("mail me at dana@land");
    expect(options()).toHaveLength(0);
    expect(page.editor!.view.dom.getAttribute("aria-expanded")).toBe("false");
  });

  it("Enter puts the chat in the sentence, and the question goes with it", async () => {
    const { onAsk } = await mount({ recall });
    await say("What did we say in @landlo");
    await press("Enter");
    expect(flat()).toBe("What did we say in Landlord agreement ");
    expect(options()).toHaveLength(0);
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ text: "What did we say in Landlord agreement", recall: [CHATS.landlord] }), { kind: "unfiled" });
    // Sent: it went with that question only.
    expect(chips()).toEqual([]);
  });

  it("↑ and ↓ move through it and around its ends", async () => {
    await mount();
    await say("Ask @");
    expect(inFront()).toBe(0);
    await press("ArrowUp");
    expect(inFront()).toBe(options().length - 1);
    await press("ArrowDown");
    await press("ArrowDown");
    expect(inFront()).toBe(1);
    const second = options()[1]!.textContent!;
    await press("Tab");
    expect(second).toContain(chips()[0]);
  });

  it("Esc closes it and leaves the words, even once they're finished", async () => {
    await mount();
    await say("Tell @sam");
    const e = await press("Escape");
    expect(e.defaultPrevented).toBe(true);
    expect(options()).toHaveLength(0);
    await say(" today");
    expect(flat()).toBe("Tell @sam today");
  });

  it("refuses a fourth chat", async () => {
    const { onAsk } = await mount({ recall });
    await say("Compare ");
    for (const typed of ["@landlo", "@grant", "@notice"]) {
      await say(typed);
      await press("Enter");
    }
    expect(chips()).toHaveLength(3);
    await say("@old");
    await press("Enter");
    expect(chips()).toHaveLength(3);
    expect(alert()).toBe(PICK_LIMIT_COPY);
    await press("Enter");
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ recall: [CHATS.landlord, CHATS.trust, CHATS.memo] }), { kind: "unfiled" });
  });

  it("offers no chats where an answer can't read them, and doesn't ask for them", async () => {
    await mount();
    await say("Use @landlo");
    expect(options()).toHaveLength(0);
    expect(asked.some((url) => url.startsWith("/api/chats"))).toBe(false);
  });

  it("never offers what was found for other letters", async () => {
    let come: (found: NameEntry[]) => void = () => {};
    const search = vi.fn<SmartServices["search"]>().mockResolvedValueOnce([{ kind: "person", id: "p9", name: "Jordan Pike", detail: null }]).mockImplementation(() => new Promise((found) => (come = found)));
    await mount({}, {}, services({ names: { ...FIRM, more: true }, search }));
    await say("Tell @jord");
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Jordan Pike")]);
    for (let i = 0; i < 4; i++) await press("Backspace");
    act(() => page.editor!.select(6, 10));
    await say("anas");
    expect(search).toHaveBeenLastCalledWith("anas", expect.anything());
    expect(options()).toHaveLength(0);
    // Nothing is in front, so Enter picks nobody by mistake.
    await act(async () => come([{ kind: "person", id: "p8", name: "Anastasia Vale", detail: null }]));
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Anastasia Vale")]);
  });

  it("asks the server when there are more names than were sent", async () => {
    const smart = services({ names: { ...FIRM, more: true }, search: vi.fn<SmartServices["search"]>(async () => [{ kind: "client", id: "k9", name: "Zephyr Marine LLC", detail: null }]) });
    await mount({}, {}, smart);
    await say("Bill @zeph");
    expect(smart.search).toHaveBeenCalledWith("zeph", expect.anything());
    expect(options()[0]!.textContent).toContain("Zephyr Marine LLC");
  });
});

describe("what is wrong", () => {
  it("is said before it's sent, and a press puts it right", async () => {
    // Sam is in a hearing from two to three.
    const day = vi.fn<SmartServices["day"]>(async (date) => [
      { id: "dana", name: "Dana Okafor", hours: defaultHours("America/New_York"), busy: [] },
      { id: "sam", name: "Sam Reyes", hours: defaultHours("America/New_York"), busy: [{ from: `${date}T19:00:00.000Z`, to: `${date}T20:00:00.000Z`, away: false }] },
    ]);
    await mount({}, {}, services({ day }));
    await say("Call Sam tomorrow at 2pm");
    await wait();
    const line = [...document.querySelectorAll("[role=status]")].find((s) => /Sam/.test(s.textContent!))!;
    expect(line).toBeDefined();
    const fix = [...line.parentElement!.querySelectorAll("button")][0]!;
    expect(fix.textContent).toMatch(/^Change it to /);
    const to = fix.textContent!.replace("Change it to ", "");
    await click(fix);
    expect(chips().at(-1)).toContain(to);
    await wait();
    expect([...document.querySelectorAll("[role=status]")].some((s) => /Sam/.test(s.textContent!))).toBe(false);
  });
});

describe("the tiles and the slider", () => {
  it("are on the first screen only, with an agreement only where one can be started", async () => {
    await mount({ onStartAgreement: undefined }, { firstRun: true });
    expect(tile("Answer")!.getAttribute("aria-pressed")).toBe("true");
    expect(tile("Agreement")).toBeUndefined();
    act(() => root!.unmount());
    root = undefined;
    document.body.replaceChildren();
    await mount({ reads: true });
    expect(tile("Answer")).toBeUndefined();
  });

  it("a tile starts the sentence, and never writes over the person's own", async () => {
    const { onAsk } = await mount({}, { firstRun: true });
    await click(tile("Message"));
    expect(flat()).toBe("Write a message to ");
    // The box's own words give way to the next tile's.
    await click(tile("Event"));
    expect(flat()).toBe("Schedule a call with ");
    act(() => page.editor!.select(0, page.editor!.sentence.scan.length));
    await say("The hearing moved to Friday");
    // No key was pressed for these: spoken, or put in by the phone's own keyboard.
    const words = flat();
    await click(tile("Message"));
    expect(flat()).toBe(words);
    expect(send().textContent).toBe("Write message");
    expect(button("Mode: Message, Quick")).toBeDefined();
    await press("Enter");
    // What the words don't say is said for them.
    expect(onAsk.mock.lastCall![0].text).toMatch(/^Write a message: The hearing moved to /);
  });

  it("a tile asks only for what isn't there yet", async () => {
    await mount({}, { firstRun: true });
    expect(tile("Strategy")!.textContent).toContain("Needs a matter");
    expect(tile("File review")!.textContent).toContain("Needs a file");
    await say("What does the lease amendment say about the Bellhaven contract dispute?");
    expect(chips()).toEqual(["Lease amendment", "Bellhaven contract dispute"]);
    expect(tile("Strategy")!.textContent).not.toContain("Needs");
    expect(tile("File review")!.textContent).not.toContain("Needs");
    expect(tile("Citations")!.textContent).not.toContain("Needs");
    expect(tile("Conflicts")!.textContent).toContain("Needs a name");
  });

  it("a file in the box is the file a tile asks for", async () => {
    await mount({ initialDocument: { name: "brief.txt", text: "See Celotex Corp. v. Catrett, 477 U.S. 317 (1986)." } }, { firstRun: true });
    for (const name of ["Citations", "File review"]) expect([name, tile(name)!.textContent]).toEqual([name, expect.not.stringContaining("Needs")]);
    expect(tile("Debrief")!.textContent).toContain("Needs a person");
  });

  it.each([
    ["Bill Ridgeway Holdings for unbilled time", ["Ask", "Do"]],
    ["Call Marcus Hale tomorrow at 2pm", ["Ask", "Do"]],
    ["Meet with Sam on Friday", ["Ask", "Do"]],
    ["Review the lease amendment for risks", ["Ask", "Check"]],
    ["Please review the lease amendment", ["Ask", "Check"]],
    ["Remind me to file the answer Friday", ["Ask", "Do"]],
    ["Tell me about the Bellhaven contract dispute", ["Ask"]],
    ["Write an email to Marcus Hale", ["Ask", "Write"]],
  ])("the tiles turn once and stay, letter by letter: %s", async (text, turns) => {
    await mount({}, { firstRun: true });
    const seen: string[] = [];
    const look = () => {
      const on = heading();
      if (seen.at(-1) !== on) seen.push(on);
    };
    for (const letter of text) {
      await say(letter, { rest: false });
      look();
    }
    await wait(PAUSE);
    look();
    expect(seen).toEqual(turns);
  });

  it("the plus has what to add, then what Spector does under its four headings", async () => {
    await mount({}, { firstRun: true });
    act(() => plus().focus());
    await press("Enter", plus());
    expect([...document.querySelectorAll<HTMLElement>("[data-add]")].map((i) => i.dataset.add)).toEqual(["file", "image", "name", "matter", "time", "app"]);
    expect(under("Ask").map((i) => i.querySelector("span span")!.textContent)).toEqual(["Answer", "Research", "Strategy"]);
    expect(under("Write").length).toBeGreaterThan(0);
    expect(under("Do").length).toBeGreaterThan(0);
    // The slider it took the place of is gone.
    expect(document.querySelector("[data-verb]")).toBeNull();
  });

  it("in a chat the plus lists each heading's three things, and choosing one starts it", async () => {
    await mount({ reads: true });
    act(() => plus().focus());
    await press("Enter", plus());
    const items = under("Check");
    expect(items.map((i) => i.querySelector("span span")!.textContent)).toEqual(["Citations", "File review", "Conflicts"]);
    await click(items[2]);
    expect(flat()).toBe("Check for conflicts with ");
    expect(send().textContent).toBe("Choose a name");
  });

  it("a chat's plus says which isn't open yet", async () => {
    await mount({ reads: true, checksOff: true });
    act(() => plus().focus());
    await press("Enter", plus());
    const items = under("Check");
    expect(items[0]!.textContent).toBe("CitationsNot open yet");
    await click(items[0]);
    expect(flat()).toBe("");
    expect(document.querySelector('a[href="/coverage"]')).not.toBeNull();
  });

  it("says which isn't open yet, and never starts it", async () => {
    const { onAsk, onStart } = await mount({ checksOff: true }, { firstRun: true });
    const { CHECKS_OFF_COPY } = await import("@/lib/check-session");
    expect(tile("Citations")!.textContent).toContain("Not open yet");
    await click(tile("Citations"));
    expect(flat()).toBe("");
    expect(document.body.textContent).toContain(CHECKS_OFF_COPY);
    expect(document.querySelector('a[href="/coverage"]')).not.toBeNull();
    // Asked for in words: the same, with the words left as they were.
    await say("Check the citations in the lease amendment");
    expect(document.body.textContent).not.toContain(CHECKS_OFF_COPY);
    expect(tile("Citations")!.getAttribute("aria-pressed")).toBe("true");
    await press("Enter");
    expect(document.body.textContent).toContain(CHECKS_OFF_COPY);
    expect(flat()).toBe("Check the citations in the Lease amendment");
    expect(onStart).not.toHaveBeenCalled();
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("reviews a file dropped in where checks aren't open", async () => {
    const { onAsk } = await mount({ checksOff: true, initialDocument: { name: "answer.docx", text: "Answer." } }, { firstRun: true });
    expect(tile("File review")!.getAttribute("aria-pressed")).toBe("true");
    expect(send().textContent).toBe("Review file");
    await click(send());
    expect(onAsk.mock.lastCall![0]).toMatchObject({ document: { name: "answer.docx" } });
    expect(onAsk.mock.lastCall![0].text).toMatch(/^Review this document\. List the risks/);
  });

  it("sentences to try are in the firm's names, step aside for the person's own, and send nothing by themselves", async () => {
    const { onAsk } = await mount({}, { firstRun: true });
    const tries = document.querySelector<HTMLElement>('section[aria-label="Sentences to try"]')!;
    const first = tries.querySelector("button")!;
    const words = first.textContent!;
    await click(first);
    await wait(PAUSE);
    expect(chips().length).toBeGreaterThan(0);
    expect(tries.hasAttribute("inert")).toBe(false);
    act(() => page.editor!.select(0, page.editor!.sentence.scan.length));
    await say("What is a tort?");
    expect(tries.hasAttribute("inert")).toBe(true);
    expect(words).not.toBe("");
    expect(onAsk).not.toHaveBeenCalled();
  });
});

describe("the bar", () => {
  it("names the coming models, and none can be picked", async () => {
    await mount();
    const mode = button("Mode: Auto, Quick")!;
    act(() => mode.focus());
    await press("Enter", mode);
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.textContent).toContain("Spector models, coming soon");
    expect([...menu.querySelectorAll('[role="menuitemradio"]')].map((i) => i.textContent!).some((t) => /Mike|Harvery|Sparta/.test(t))).toBe(false);
  });

  it("an app the firm hasn't connected says what Spector does instead, and opens its page", async () => {
    const { onAsk } = await mount();
    await say("Send a @gmail");
    await press("Enter");
    await say("to Sam");
    expect(document.body.textContent).toContain("Gmail isn’t connected yet. Spector writes it, you send it.");
    await click(button("See Gmail"));
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Gmail");
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("a visitor has none of it", () => {
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    act(() =>
      root!.render(
        <TooltipProvider>
          <Composer onStart={async () => true} starting={false} running={false} onStop={() => undefined} firstRun />
        </TooltipProvider>,
      ),
    );
    expect(document.querySelector("[data-testid=composer-plus]")).toBeNull();
    expect(document.querySelector('button[aria-label^="Integrations"]')).toBeNull();
    expect(document.querySelector('section[aria-label="What Spector can do"]')).toBeNull();
  });
});

describe("in the sample firm, where everyone is a visitor", () => {
  const MOTION = { name: "Motion to dismiss.pdf", text: "The complaint fails to state a claim." };
  const TWOMBLY = "550 U.S. 544";
  const sampleOf = () => ({
    examples: [
      { fn: "review" as const, text: "Review the lease amendment for risks" },
      { fn: "message" as const, text: "Email Marcus about the lease amendment" },
    ],
    onOwnFile: vi.fn(),
    cite: vi.fn(() => ({ state: "ok" as const, said: "550 U.S. 544 is Bell Atlantic Corp. v. Twombly.", note: null, link: null })),
  });
  const tries = () => [...document.querySelectorAll<HTMLElement>('section[aria-label="Sentences to try"] button')];

  it("it opens with a case and a question, and asks it from that case", async () => {
    const { onAsk } = await mount({ sample: sampleOf(), initialDocument: MOTION }, { firstRun: true, initialText: "What does the lease amendment say about this motion?" });
    await wait(PAUSE);
    expect(kept()).toEqual([expect.stringContaining("Motion to dismiss.pdf")]);
    expect(chips()).toEqual(["Lease amendment"]);
    await click(send());
    expect(onAsk.mock.lastCall![0]).toMatchObject({ document: { name: "Motion to dismiss.pdf" }, reads: [{ id: "lease" }] });
  });

  it("offers the sample's own sentences, and one of them is asked without the case that was there", async () => {
    const { onAsk } = await mount({ sample: sampleOf(), initialDocument: MOTION }, { firstRun: true, initialText: "What does this motion say?" });
    expect(tries().map((b) => b.textContent)).toEqual([expect.stringContaining("Review the lease amendment for risks"), expect.stringContaining("Email Marcus about the lease amendment")]);
    // The words it opened with are the box's own: they step aside for an example.
    await click(tries()[1]);
    await wait(PAUSE);
    expect(kept()).toEqual([]);
    expect(flat()).toBe("Email Marcus Hale about the Lease amendment");
    await click(send());
    expect(onAsk.mock.lastCall![0]).toMatchObject({ document: null, writes: true });
  });

  it("a file or a long text of the visitor's own is never taken in, by any way there is", async () => {
    const sample = sampleOf();
    await mount({ sample }, { firstRun: true });
    const picker = vi.spyOn(document.querySelector<HTMLInputElement>('input[type="file"]')!, "click");
    await click(button("Attach a file"));
    expect(sample.onOwnFile).toHaveBeenCalledTimes(1);
    const drop = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer: { types: ["Files"], files: [new File(["Ours."], "ours.txt")] } });
    act(() => void window.dispatchEvent(drop));
    expect(sample.onOwnFile).toHaveBeenCalledTimes(2);
    await paste("Our own agreement. ".repeat(200));
    expect(sample.onOwnFile).toHaveBeenCalledTimes(3);
    await say("Review ");
    await click(send());
    await click(options().at(-1));
    expect(sample.onOwnFile).toHaveBeenCalledTimes(4);
    expect(picker).not.toHaveBeenCalled();
    expect(kept()).toEqual([]);
    expect(flat()).toBe("Review ");
  });

  it("nothing on the page is looked up elsewhere, no app is offered, and a choice of mode isn't kept", async () => {
    const sample = sampleOf();
    await mount({ sample }, { firstRun: true });
    await say(`Is ${TWOMBLY} still good law?`);
    // The list of law books comes with the page's own scripts.
    await act(async () => void (await vi.dynamicImportSettled()));
    await wait(PAUSE);
    expect(sample.cite).toHaveBeenCalledWith(TWOMBLY);
    // A tool's name is only a word here.
    await say(" Send it by gmail.");
    expect(chips()).toEqual([TWOMBLY]);
    expect(document.querySelector('button[aria-label^="Integrations"]')).toBeNull();
    const mode = button("Mode: Auto, Quick")!;
    act(() => mode.focus());
    await press("Enter", mode);
    const menu = document.querySelector('[role="menu"]')!;
    expect(menu.textContent).not.toContain("coming soon");
    await click([...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((i) => i.textContent!.includes("Thorough")));
    expect(button("Mode: Thorough")).toBeDefined();
    expect(localStorage.length).toBe(0);
    expect(asked).toEqual([]);
  });
});
