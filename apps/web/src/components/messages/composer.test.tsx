// @vitest-environment jsdom
import type { Ask, MessageFile, Typed } from "@spector/core/messages";
import { Activity, act, createRef } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { ChannelView } from "@/server/messages/channel";
import type { ComposerData } from "@/server/messages/panels";
import type { ComposerHandle } from "./composer";

const server = {
  saveDraft: vi.fn(async () => {}),
  setTyping: vi.fn(async () => {}),
  startUploads: vi.fn(async (_: string, files: MessageFile[]) => ({ ok: true, data: files.map((f, i) => ({ id: `up-${f.name}`, mime: `declared/${i}`, uploadUrl: `https://files.example/${f.name}` })) })),
  discardUploads: vi.fn(async () => {}),
};
vi.mock("@/server/messages/actions", () => server);
const firm = {
  names: {
    channels: [
      { id: "b", name: "bell-general", archived: false },
      { id: "g", name: "firm-general", archived: false },
      { id: "r", name: "general-news", archived: false },
      { id: "o", name: "general-old", archived: true },
    ],
    people: [],
  },
  refresh: vi.fn(),
};
vi.mock("./names", () => ({ useNames: () => firm }));

const { Composer } = await import("./composer");
const { completing } = await import("./typing");
const { holdDraft } = await import("./drafts");

/** Every upload, newest last: a stand-in for XMLHttpRequest. */
let uploads: Upload[] = [];
class Upload {
  upload: { onprogress?: (e: unknown) => void } = {};
  status = 0;
  headers: Record<string, string> = {};
  url = "";
  stopped = false;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  constructor() {
    uploads.push(this);
  }
  open(_: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send() {}
  abort() {
    this.stopped = true;
    this.onabort?.();
  }
  finish(status = 200) {
    return act(async () => {
      this.status = status;
      this.onload?.();
    });
  }
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  globalThis.XMLHttpRequest = Upload as unknown as typeof XMLHttpRequest;
});

const PEOPLE: ComposerData["people"] = [
  { id: "jose", label: "José Álvarez", hint: null },
  { id: "john-1", label: "John Smith", hint: "john@marrow.example" },
  { id: "john-2", label: "John Smith", hint: "jsmith@marrow.example" },
  { id: "priya", label: "Priya Natarajan", hint: null },
];
let channelId = "";
let n = 0;
let root: Root;
const onSend = vi.fn();
const onSchedule = vi.fn<(m: unknown, at: string) => Promise<string | null>>();
const onAsk = vi.fn<(question: string, namesRecord: boolean) => void>();
const onCommand = vi.fn<(asked: Ask) => Promise<string | null>>();

const handle = createRef<ComposerHandle>();
/** In a conversation or, with `thread`, in one of its threads. */
const composer = ({ hidden = false, memberCount = 3, thread = null as string | null, draft = null as Typed | null, spector = false } = {}) => (
  <TooltipProvider>
    <Activity mode={hidden ? "hidden" : "visible"}>
      <Composer
        ref={handle}
        thread={thread}
        channel={{ id: channelId, kind: "matter", title: "#bell-dispute", memberCount, canPost: true } as ChannelView}
        data={{ people: PEOPLE, draft }}
        timeZone="America/New_York"
        onSend={onSend}
        onSchedule={thread ? undefined : onSchedule}
        onCommand={thread ? undefined : onCommand}
        onAsk={spector ? onAsk : undefined}
        onEditLast={() => {}}
      />
    </Activity>
  </TooltipProvider>
);
const show = (as?: Parameters<typeof composer>[0]) => act(() => root.render(composer(as)));
const field = () => document.querySelector("textarea")!;
/** Text in a field, past React: as the browser puts it there. */
const put = (el: HTMLTextAreaElement | HTMLInputElement, value: string) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
const type = (value: string, caret = value.length) =>
  act(() => {
    put(field(), value);
    field().setSelectionRange(caret, caret);
    field().dispatchEvent(new Event("input", { bubbles: true }));
    field().dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
  });
/** Presses a key in the field. True when the browser is left to do what it does with it. */
const press = (key: string, more: KeyboardEventInit & { keyCode?: number } = {}) => {
  let left = true;
  act(() => {
    left = field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
  });
  return left;
};
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
/** As the browser does it: the button takes the keyboard, then it's clicked. */
const click = async (el: HTMLElement) => {
  await act(async () => {
    if (el instanceof HTMLButtonElement) el.focus();
    el.click();
    await new Promise((r) => setTimeout(r, 0));
  });
};
const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const later = async () => {
  await act(async () => {
    button("Schedule for later").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
  await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === "Tomorrow at 9:00 AM")!);
};
const paste = async (files: File[], text = "") => {
  const e = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), {
    clipboardData: { files, types: [...(text ? ["text/plain"] : []), "Files"], getData: () => text },
  });
  await act(async () => {
    field().dispatchEvent(e);
    await new Promise((r) => setTimeout(r, 0));
  });
  return !e.defaultPrevented;
};
const picture = (name: string) => new File(["x"], name, { type: "image/png" });

beforeEach(() => {
  channelId = `c${n++}`;
  uploads = [];
  onSchedule.mockReset().mockResolvedValue(null);
  onCommand.mockReset().mockResolvedValue(null);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("the composer's draft", () => {
  it("is gone from a conversation you come back to, once it's deleted in Drafts & sent", () => {
    show();
    type("half a thought");
    show({ hidden: true });
    act(() => holdDraft(channelId, { text: "", mentions: [] }));
    show();
    expect(field().value).toBe("");
  });

  it("is there when you come back, if you kept it", () => {
    show();
    type("half a thought");
    show({ hidden: true });
    expect(server.saveDraft).toHaveBeenLastCalledWith(channelId, { text: "half a thought", mentions: [] });
    show();
    expect(field().value).toBe("half a thought");
  });
});

describe("scheduling", () => {
  it("takes the message out of the field at once, so it isn't sent now as well", async () => {
    let answer: (error: string | null) => void = () => {};
    onSchedule.mockReturnValue(new Promise((r) => (answer = r)));
    show();
    type("the closing is on Friday");
    await later();
    expect(field().value).toBe("");
    press("Enter");
    expect(onSend).not.toHaveBeenCalled();
    type("something else");
    await act(async () => answer(null));
    expect(field().value).toBe("something else");
  });

  it("puts it back when it's refused, ahead of anything typed since", async () => {
    let answer: (error: string | null) => void = () => {};
    onSchedule.mockReturnValue(new Promise((r) => (answer = r)));
    show();
    type("the closing is on Friday");
    await later();
    type("something else");
    await act(async () => answer("That time has passed."));
    expect(field().value).toBe("the closing is on Friday\nsomething else");
    expect(document.body.textContent).toContain("That time has passed.");
  });
});

describe("@here and @channel in a big conversation", () => {
  it("ask first, wherever a message mentions them", async () => {
    show({ memberCount: 14 });
    type("*@channel* please read");
    press("Enter");
    expect(onSend).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("Notify 14 people?");
    await click(button("Send", dialog()!));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("ask before scheduling too", async () => {
    show({ memberCount: 14 });
    type("@channel the filing is due");
    await later();
    expect(onSchedule).not.toHaveBeenCalled();
    await click(button("Schedule", dialog()!));
    expect(onSchedule).toHaveBeenCalledTimes(1);
  });

  it("don't ask for text that isn't a mention, or a few people", async () => {
    show({ memberCount: 14 });
    type("use `@channel` for that");
    press("Enter");
    show({ memberCount: 3 });
    type("@channel lunch?");
    press("Enter");
    expect(onSend).toHaveBeenCalledTimes(2);
  });
});

describe("completing a name", () => {
  it("finds people however their accents are typed", () => {
    show();
    type("ask @alv");
    expect(options()).toEqual(["José Álvarez"]);
    press("Enter");
    expect(field().value).toBe("ask @José Álvarez ");
  });

  it("tells two people by one name apart, and mentions the one picked", () => {
    show();
    type("@smith");
    expect(options()).toEqual(["John Smithjohn@marrow.example", "John Smithjsmith@marrow.example"]);
    press("Enter");
    type("@smith");
    press("ArrowDown");
    press("Enter");
    press("Enter");
    const { typed } = onSend.mock.lastCall![0];
    const named = typed.mentions.filter((m: { label: string }) => typed.text.includes(`@${m.label}`));
    expect(named.map((m: { id: string }) => m.id)).toEqual(["john-2"]);
  });

  it("replaces the whole word the caret is in", () => {
    show();
    type("@priya can you look", 4);
    press("Enter");
    expect(field().value).toBe("@Priya Natarajan can you look");
    expect(completing("@priya can", 4)).toEqual({ sign: "@", query: "pri", from: 0, to: 6 });
  });

  it("leaves the word that comes next, when the name is put in front of one", async () => {
    show();
    const picked = (typed: string, caret: number) => {
      type(typed, caret);
      press("Enter");
      return field().value;
    };
    expect(picked("call @tomorrow", 6)).toBe("call @José Álvarez tomorrow");
    expect(picked("ask @prabout it", 7)).toBe("ask @Priya Natarajan about it");
    expect(picked("done :tadat last", 9)).toBe("done 🎉 at last");
    // Not the rest of the name itself.
    expect(picked("ask @priya nat", 7)).toBe("ask @Priya Natarajan nat");
    expect(picked("done :tada", 9)).toBe("done 🎉 ");
  });

  it("goes on over a space, and is over once the name is there", () => {
    show();
    type("@priya nat");
    expect(options()).toEqual(["Priya Natarajan"]);
    press("Enter");
    expect(field().value).toBe("@Priya Natarajan ");
    expect(options()).toEqual([]);
    press("Enter");
    expect(onSend.mock.lastCall![0].typed.mentions).toEqual([{ id: "priya", label: "Priya Natarajan", name: "Priya Natarajan" }]);
  });

  it("offers the channels that begin with what's typed first, and none that's archived", () => {
    show();
    expect(firm.refresh).not.toHaveBeenCalled();
    type("see #general");
    expect(options()).toEqual(["#general-news", "#bell-general", "#firm-general"]);
    // Whoever begins one may mean a channel that's just been made.
    expect(firm.refresh).toHaveBeenCalledOnce();
    press("Enter");
    expect(field().value).toBe("see #general-news ");
  });

  it("turns an emoji's whole name into the emoji", () => {
    show();
    type("done :tada:");
    expect(field().value).toBe("done 🎉");
    type("at 4:10: or so:");
    expect(field().value).toBe("at 4:10: or so:");
  });
});

describe("naming a record", () => {
  const HALE = { kind: "matter", id: "5eed3000-0000-4000-8000-000000000001", title: "Hale v. Ortiz", detail: "HO-2026-003 · Marcus Hale" };
  const CLIENT = { kind: "client", id: "5eed3000-0000-4000-8000-000000000002", title: "Priya Natarajan", detail: null };
  const asked = vi.fn((q: string): unknown[] => [CLIENT, HALE].filter((r) => `${r.title} ${r.detail}`.toLowerCase().includes(q)));
  const pause = (ms = 200) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async (_: string, { body }: { body: string }) => Response.json({ found: asked((JSON.parse(body) as { q: string }).q) })));
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("offers what's found after the people, and the message carries what it is", async () => {
    show();
    type("ask about @hale v");
    expect(options()).toEqual([]);
    await pause();
    expect(fetch).toHaveBeenCalledWith("/api/messages/records", expect.objectContaining({ method: "POST" }));
    expect(asked).toHaveBeenLastCalledWith("hale v");
    expect(options()).toEqual(["Hale v. OrtizHO-2026-003 · Marcus HaleMatter"]);
    press("Tab");
    expect(field().value).toBe("ask about @Hale v. Ortiz ");
    press("Enter");
    expect(onSend.mock.lastCall![0].typed.mentions).toEqual([{ id: HALE.id, kind: "matter", label: "Hale v. Ortiz", name: "Hale v. Ortiz" }]);
  });

  it("asks once typing pauses, from two letters, and not again for more of a name that finds nothing", async () => {
    show();
    type("@");
    expect(document.querySelector('[role="listbox"]')!.parentElement!.textContent).toContain("Keep typing to find a client, matter, document or event.");
    type("@h");
    await pause();
    expect(asked).not.toHaveBeenCalled();
    for (const s of ["@ha", "@hal", "@halo"]) type(s);
    await pause();
    expect(asked.mock.calls).toEqual([["halo"]]);
    type("@halo can you look");
    await pause();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("keeps a client and a colleague of one name apart", async () => {
    show();
    type("@priya");
    press("Enter");
    type("@Priya Natarajan and @priya");
    await pause();
    expect(options()).toEqual(["Priya Natarajan", "Priya NatarajanClient"]);
    press("ArrowDown");
    press("Enter");
    expect(field().value).toBe("@Priya Natarajan and @Priya Natarajan (2) ");
    press("Enter");
    expect(onSend.mock.lastCall![0].typed.mentions).toEqual([expect.objectContaining({ id: "priya", label: "Priya Natarajan" }), expect.objectContaining({ kind: "client", label: "Priya Natarajan (2)" })]);
  });

  it("keeps the name that's there when you come back to its end, and Enter sends it", async () => {
    show();
    type("ask @hale");
    await pause();
    press("Enter");
    // Another one that goes on from the same words.
    asked.mockImplementation(() => [{ ...CLIENT, title: "Hale v. Ortiz Holdings" }, HALE]);
    type("ask @Hale v. Ortiz");
    await pause();
    expect(options()).toEqual(["Hale v. OrtizMatter", "Hale v. Ortiz HoldingsClient"]);
    press("Enter");
    expect(onSend.mock.lastCall![0].typed).toMatchObject({ text: "ask @Hale v. Ortiz", mentions: [{ id: HALE.id }] });
    // The other is still there to choose, and nothing's offered when there's no other.
    type("ask @hale");
    await pause();
    press("ArrowDown");
    press("Enter");
    type("ask @Hale v. Ortiz's lease", 18);
    await pause();
    press("ArrowDown");
    press("Tab");
    expect(field().value).toBe("ask @Hale v. Ortiz Holdings 's lease");
    asked.mockImplementation((q: string) => [CLIENT, HALE].filter((r) => `${r.title} ${r.detail}`.toLowerCase().includes(q)));
  });

  it("isn't offered in a topic or a status, which everyone reads as it's typed", async () => {
    show();
    for (const command of ["/topic Files for @hale", "/status In court on @hale", "/invite @hale"]) {
      type(command);
      await pause();
      expect(options()).toEqual([]);
    }
    expect(asked).not.toHaveBeenCalled();
    type("about @hale");
    await pause();
    press("Tab");
    type("/topic about @Hale v. Ortiz");
    press("Escape");
    press("Enter");
    expect(onCommand).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Take “@Hale v. Ortiz” out.");
  });

  it("goes on without them when they can't be asked for", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("offline"));
    show();
    type("@priya");
    await pause();
    expect(options()).toEqual(["Priya Natarajan"]);
  });

  it("starts from the button too", async () => {
    show();
    type("see");
    await click(button("Name a person or a record"));
    expect(field().value).toBe("see @");
    expect(options()).toContain("Priya Natarajan");
  });
});

describe("a link", () => {
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  const input = (name: string) => document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent === name)!.htmlFor) as HTMLInputElement;
  const fill = (name: string, value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(name), value);
      input(name).dispatchEvent(new Event("input", { bubbles: true }));
    });
  const pasteText = (text: string) => paste([], text);

  it("is made of the words that are selected", async () => {
    show();
    type("see the markup today");
    act(() => field().setSelectionRange(4, 14));
    press("u", { metaKey: true, shiftKey: true });
    expect(dialog()!.textContent).toContain("Add link");
    expect(input("Text").value).toBe("the markup");
    expect(document.activeElement).toBe(input("Link"));
    fill("Link", "javascript:alert(1)");
    await click(button("Save"));
    expect(dialog()!.textContent).toContain("That isn’t a web address.");
    fill("Link", "example.com/a");
    await click(button("Save"));
    await settle();
    expect(dialog()).toBeNull();
    expect(field().value).toBe("see [the markup](https://example.com/a) today");
    expect(document.activeElement).toBe(field());
  });

  it("leaves the spaces and lines around the words where they are", async () => {
    show();
    type("see word next");
    act(() => field().setSelectionRange(4, 9));
    expect(await pasteText("https://example.com/a")).toBe(false);
    expect(field().value).toBe("see [word](https://example.com/a) next");
    type("one\ntwo");
    act(() => field().setSelectionRange(0, 4));
    press("u", { metaKey: true, shiftKey: true });
    expect(input("Text").value).toBe("one");
    fill("Link", "https://example.com/a");
    await click(button("Save"));
    await settle();
    expect(field().value).toBe("[one](https://example.com/a)\ntwo");
  });

  it("is changed, or taken off, from inside it", async () => {
    show();
    type("see [the markup](https://example.com/a) today", 8);
    await click(button("Link"));
    expect(dialog()!.textContent).toContain("Edit link");
    expect([input("Text").value, input("Link").value]).toEqual(["the markup", "https://example.com/a"]);
    fill("Text", "the [marked copy");
    await click(button("Save"));
    expect(dialog()!.textContent).toContain("half a pair of brackets");
    await click(button("Remove link"));
    await settle();
    expect(field().value).toBe("see the markup today");
  });

  it("saved as it was leaves the caret where it's put next", async () => {
    show();
    type("see [the markup](https://example.com/a) today", 8);
    press("u", { metaKey: true, shiftKey: true });
    await click(button("Save"));
    await settle();
    expect(field().selectionStart).toBe("see [the markup](https://example.com/a)".length);
    type("see [the markup](https://example.com/a) today,");
    expect(field().selectionStart).toBe(field().value.length);
  });

  it("without words of its own stays apart from a word right after it, and only that", async () => {
    show();
    for (const [after, becomes] of [["today", "https://example.com/a today"], [". Then", "https://example.com/a. Then"], [" today", "https://example.com/a today"]] as const) {
      type(`see ${after}`, 4);
      press("u", { metaKey: true, shiftKey: true });
      fill("Link", "https://example.com/a");
      await click(button("Save"));
      await settle();
      expect(field().value).toBe(`see ${becomes}`);
    }
  });

  it("is an address pasted over words, and nowhere else", async () => {
    show();
    type("see the markup");
    act(() => field().setSelectionRange(4, 14));
    expect(await pasteText("https://example.com/a")).toBe(false);
    expect(field().value).toBe("see [the markup](https://example.com/a)");
    expect(await pasteText("https://example.com/b")).toBe(true);
    act(() => field().setSelectionRange(0, 3));
    expect(await pasteText("not an address")).toBe(true);
  });
});

describe("the formatting buttons", () => {
  const tools = () => [...document.querySelectorAll<HTMLElement>('[role="toolbar"][aria-label="Formatting"] button')];
  const stops = () => tools().filter((b) => b.tabIndex === 0).map((b) => b.getAttribute("aria-label"));
  const on = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));

  it("are one stop for the Tab key, and the arrows go along them", () => {
    show();
    expect(tools().map((b) => b.getAttribute("aria-label"))).toEqual(["Bold", "Italic", "Strikethrough", "Link", "Code", "Numbered list", "Bulleted list", "Quote", "Code block"]);
    expect(stops()).toEqual(["Bold"]);
    act(() => tools()[0]!.focus());
    on("ArrowRight");
    on("ArrowRight");
    expect(stops()).toEqual(["Strikethrough"]);
    on("Home");
    on("ArrowLeft");
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Code block");
    expect(stops()).toEqual(["Code block"]);
  });

  it("can be put away, and stay away", async () => {
    show();
    await click(button("Hide formatting"));
    expect(tools()).toEqual([]);
    show({ thread: "t1" });
    expect(tools()).toEqual([]);
    await click(button("Show formatting"));
    expect(tools()).toHaveLength(9);
  });
});

describe("⌘Z", () => {
  /** The browser's own typing, which it can undo. */
  const typed = vi.fn((command: string, _: boolean, text: string) => {
    const el = document.activeElement as HTMLTextAreaElement;
    const { selectionStart: from, selectionEnd: to, value } = el;
    const next = value.slice(0, from) + (command === "delete" ? "" : text) + value.slice(to);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  beforeEach(() => void Object.assign(document, { execCommand: typed }));
  afterEach(() => void Reflect.deleteProperty(document, "execCommand"));

  it("can take back a mark, a name and an emoji: each is typed, and only what changes", async () => {
    show();
    type("ask @alv");
    press("Enter");
    expect(typed).toHaveBeenLastCalledWith("insertText", false, "José Álvarez ");
    expect(field().value).toBe("ask @José Álvarez ");
    expect(field().selectionStart).toBe("ask @José Álvarez ".length);
    act(() => field().setSelectionRange(0, 3));
    press("b", { metaKey: true });
    expect(field().value).toBe("*ask* @José Álvarez ");
    expect([field().selectionStart, field().selectionEnd]).toEqual([1, 4]);
    press("b", { metaKey: true });
    expect(field().value).toBe("ask @José Álvarez ");
    type("ask @José Álvarez :tada:");
    expect(typed).toHaveBeenLastCalledWith("insertText", false, "🎉");
    expect(field().value).toBe("ask @José Álvarez 🎉");
    press("Enter");
    // The one picked is still meant.
    expect(onSend.mock.lastCall![0].typed.mentions).toEqual([expect.objectContaining({ id: "jose" })]);
  });

  it("takes back what was typed in one go: the page leaves the field alone between its letters", () => {
    show();
    type("a");
    type("ab");
    // Its default text is in the page, and a change to that ends what the browser takes back at once.
    expect([field().value, field().defaultValue]).toEqual(["ab", ""]);
  });

  it("never halves an emoji", async () => {
    show();
    type("👍");
    act(() => field().setSelectionRange(0, 2));
    await click(button("Emoji"));
    await click(button("-1"));
    // Both begin with the same half.
    expect(typed).toHaveBeenLastCalledWith("insertText", false, "👎");
    expect(field().value).toBe("👎");
  });
});

describe("the keyboard", () => {
  it("leaves the Enter that ends Japanese input alone", () => {
    show();
    type("にほん");
    expect(press("Enter", { keyCode: 229 })).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("goes by the letter, not by where the key sits", () => {
    show();
    type("word");
    act(() => field().setSelectionRange(0, 4));
    // Dvorak: C is where QWERTY has I.
    expect(press("c", { code: "KeyI", metaKey: true })).toBe(true);
    expect(field().value).toBe("word");
    expect(press("b", { code: "KeyN", metaKey: true })).toBe(false);
    expect(field().value).toBe("*word*");
  });

  it("knows a shifted digit by its key, whatever it types", () => {
    show();
    type("word");
    press("*", { code: "Digit8", metaKey: true, shiftKey: true });
    expect(field().value).toBe("- word");
  });
});

it.each([
  ["", null, "Early bird"],
  [", after the draft it hadn't shown yet", { text: "Ask @Sam Reyes", mentions: [{ id: "sam", label: "Sam Reyes" }] }, "Ask @Sam Reyes\nEarly bird"],
  [", once, where the draft is how it begins", { text: "Early", mentions: [] }, "Early bird"],
])("keeps what's typed before the page is ready%s", (_, draft, text) => {
  const host = document.createElement("div");
  host.innerHTML = renderToString(composer({ draft }));
  document.body.append(host);
  put(field(), "Early bird");
  let early: Root;
  act(() => void (early = hydrateRoot(host, composer({ draft }))));
  expect(field().value).toBe(text);
  press("Enter");
  expect(onSend.mock.lastCall![0].typed).toEqual({ text, mentions: draft?.mentions ?? [] });
  expect(field().value).toBe("");
  act(() => early.unmount());
});

describe("the field has the keyboard again", () => {
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  it("after an emoji is picked, where it was", async () => {
    show();
    type("done and dusted", 4);
    await click(button("Emoji"));
    await click(button("tada"));
    await settle();
    expect(field().value).toBe("done🎉 and dusted");
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe("done🎉".length);
  });

  it("after Enter picks the first emoji found", async () => {
    show();
    type("done ");
    await click(button("Emoji"));
    const search = document.querySelector<HTMLInputElement>('[aria-label="Search emoji"]')!;
    const enter = () => act(() => void search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    // Nothing's looked for yet, so there's no first one.
    enter();
    expect(field().value).toBe("done ");
    act(() => {
      put(search, "tada");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    enter();
    await settle();
    expect(field().value).toBe("done 🎉");
    expect(document.activeElement).toBe(field());
  });

  it("after a time is chosen, or a question is answered", async () => {
    show({ memberCount: 14 });
    type("@here the closing is on Friday");
    await later();
    await click(button("Cancel", dialog()!));
    await settle();
    expect(document.activeElement).toBe(field());
    type("the closing is on Friday");
    await later();
    await settle();
    expect(document.activeElement).toBe(field());
  });
});

describe("files", () => {
  const chips = () => [...document.querySelectorAll('[aria-label="Attached files"] li')].map((li) => li.firstChild!.textContent);

  it("come from a paste only when that's what was copied", async () => {
    show();
    // Excel: the cells as text, and a picture of them.
    expect(await paste([picture("image.png")], "Rent\t4,000")).toBe(true);
    expect(chips()).toEqual([]);
    // A file copied in Finder: the file, and its name as text.
    expect(await paste([picture("Scan 1.png")], "Scan 1.png")).toBe(false);
    expect(chips()).toEqual(["Scan 1.png"]);
    expect(await paste([picture("image.png")])).toBe(false);
    expect(chips()).toEqual(["Scan 1.png", "image.png"]);
  });

  it("are uploaded as the type they were declared, and the message waits for them", async () => {
    show();
    type("the lease");
    await paste([picture("lease.png")]);
    press("Enter");
    expect(onSend).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Your files are still uploading.");
    expect(uploads[0]!.headers["content-type"]).toBe("declared/0");
    await uploads[0]!.finish();
    expect(document.body.textContent).not.toContain("still uploading");
    press("Enter");
    expect(onSend.mock.lastCall![0].files.map((f: MessageFile) => f.id)).toEqual(["up-lease.png"]);
    expect(chips()).toEqual([]);
    expect(server.discardUploads).not.toHaveBeenCalled();
  });

  it("hold the message from the moment they're added", async () => {
    show();
    type("the lease");
    let start = () => {};
    server.startUploads.mockImplementationOnce((_, files) => new Promise((r) => (start = () => r({ ok: true, data: files.map((f) => ({ id: `up-${f.name}`, mime: "a/b", uploadUrl: "https://files.example/x" })) }))));
    act(() => handle.current!.attach([picture("lease.png")]));
    expect(chips()).toEqual(["lease.png"]);
    press("Enter");
    expect(onSend).not.toHaveBeenCalled();
    await act(async () => start());
  });

  it("are given back when they're taken off or don't arrive, and stop uploading", async () => {
    show();
    await paste([picture("one.png")]);
    await click(button("Remove one.png"));
    expect(uploads[0]!.stopped).toBe(true);
    expect(server.discardUploads).toHaveBeenLastCalledWith(["up-one.png"]);
    expect(document.body.textContent).not.toContain("didn't upload");
    await paste([picture("two.png")]);
    await uploads[1]!.finish(500);
    expect(server.discardUploads).toHaveBeenLastCalledWith(["up-two.png"]);
    expect(document.body.textContent).toContain("two.png didn't upload. Try again.");
    expect(chips()).toEqual([]);
  });

  it("taken off before their upload starts never start it", async () => {
    show();
    let start = () => {};
    server.startUploads.mockImplementationOnce((_, files) => new Promise((r) => (start = () => r({ ok: true, data: files.map((f) => ({ id: `up-${f.name}`, mime: "a/b", uploadUrl: "https://files.example/x" })) }))));
    await paste([picture("one.png")]);
    await click(button("Remove one.png"));
    await act(async () => start());
    expect(uploads).toEqual([]);
    expect(server.discardUploads).toHaveBeenLastCalledWith(["up-one.png"]);
  });
});

describe("a reply in a thread", () => {
  const also = () => document.querySelector<HTMLElement>('[role="checkbox"]')!;

  it("stays in the thread unless it's also sent to the channel, once", async () => {
    show({ thread: "t1" });
    expect(field().getAttribute("aria-label")).toBe("Reply to the thread in #bell-dispute");
    type("on it");
    press("Enter");
    expect(onSend).toHaveBeenLastCalledWith({ typed: { text: "on it", mentions: [] }, files: [], alsoInChannel: false });
    await click(also());
    type("done");
    press("Enter");
    expect(onSend).toHaveBeenLastCalledWith(expect.objectContaining({ alsoInChannel: true }));
    expect(also().getAttribute("aria-checked")).toBe("false");
  });

  it("offers no @here or @channel and no time to send it at, and tells no one you're typing", () => {
    show({ thread: "t1" });
    type("@");
    expect(document.querySelector('[role="listbox"]')!.textContent).not.toContain("@channel");
    expect(document.querySelector('[role="listbox"]')!.textContent).toContain("Priya Natarajan");
    expect(button("Schedule for later")).toBeUndefined();
    expect(server.setTyping).not.toHaveBeenCalled();
  });

  it("asks before @channel reaches many people, when it's sent there too", async () => {
    show({ thread: "t1", memberCount: 14 });
    type("@channel done");
    press("Enter");
    expect(onSend).toHaveBeenCalledTimes(1);
    await click(also());
    type("@channel done");
    press("Enter");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Notify 14 people?");
  });

  it("keeps a draft of its own", () => {
    vi.useFakeTimers();
    show({ thread: "t1" });
    type("half a thought");
    act(() => void vi.advanceTimersByTime(1000));
    expect(server.saveDraft).toHaveBeenCalledWith(channelId, { text: "half a thought", mentions: [] }, "t1");
    vi.useRealTimers();
    show();
    expect(field().value).toBe("");
  });
});

describe("a command", () => {
  const said = () => document.querySelector('span[role="status"]')?.textContent;
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

  it("is completed where the message begins, and done instead of sent", async () => {
    show();
    type("/");
    expect(options()[0]).toBe("/remindme to … tomorrow at 9Get a reminder");
    type("/mu");
    expect(options()).toEqual(["/muteMute the conversation, or unmute it"]);
    press("Enter");
    expect(field().value).toBe("/mute ");
    expect(onCommand).not.toHaveBeenCalled();
    press("Enter");
    await settle();
    expect(onCommand).toHaveBeenCalledWith({ does: "mute" });
    expect(onSend).not.toHaveBeenCalled();
    expect(field().value).toBe("");
  });

  it("comes back with why it wasn't done, ahead of what's been typed since", async () => {
    let answer: (error: string | null) => void = () => {};
    onCommand.mockReturnValue(new Promise((r) => (answer = r)));
    show();
    type("/topic Closes Friday");
    press("Enter");
    type("meanwhile");
    await act(async () => answer("This channel is archived."));
    expect(field().value).toBe("/topic Closes Friday\nmeanwhile");
    expect(said()).toBe("This channel is archived.");
  });

  it("stays in the field when it has to be put another way", () => {
    show();
    type("/remind me to call the clerk");
    press("Enter");
    expect(onCommand).not.toHaveBeenCalled();
    expect(field().value).toBe("/remind me to call the clerk");
    expect(said()).toBe("Say when, like “tomorrow at 9” or “in 20 minutes”.");
    type("/remind me to call the clerk tomorrow");
    expect(said()).toBeUndefined();
  });

  it("isn't for a time, for files or for a thread, and nothing else that begins with a slash is one", async () => {
    show();
    type("/leave");
    await later();
    expect(said()).toBe("A command can’t be scheduled.");
    expect(onSchedule).not.toHaveBeenCalled();
    type("/s/ Jane Doe");
    press("Enter");
    expect(onSend).toHaveBeenLastCalledWith(expect.objectContaining({ typed: { text: "/s/ Jane Doe", mentions: [] } }));
    show({ thread: "t1" });
    type("/");
    expect(options()).toEqual([]);
    type("/leave");
    press("Enter");
    expect(said()).toBe("Commands go in the conversation, not in a thread.");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onCommand).not.toHaveBeenCalled();
  });
});

describe("asking Spector", () => {
  const status = () => document.querySelector('[role="status"]')?.textContent;

  it("is offered first where a message begins, and nowhere else", () => {
    show({ spector: true });
    type("@");
    expect(options()[0]).toBe("SpectorAnswers only you");
    type("@sp");
    expect(options()).toEqual(["SpectorAnswers only you"]);
    press("Enter");
    expect(field().value).toBe("@Spector ");
    type("thanks @sp");
    expect(options()).toEqual([]);
    type("@jo");
    expect(options()).toEqual(["José Álvarez", "John Smithjohn@marrow.example", "John Smithjsmith@marrow.example"]);
  });

  it("says who'll see it, asks and posts nothing, and tells no one you're typing", () => {
    show({ spector: true, memberCount: 50 });
    type("@Spector what did @channel decide?");
    expect(status()).toBe("Only you will see the answer.");
    expect(button("Schedule for later")).toBeUndefined();
    act(() => button("Ask").click());
    expect(onAsk).toHaveBeenCalledExactlyOnceWith("what did @channel decide?", false);
    expect(dialog()).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    expect(server.setTyping).not.toHaveBeenCalledWith(channelId, true);
    expect(field().value).toBe("");
    expect(button("Send")).toBeTruthy();
  });

  it("asks from a thread, and needs a question it can read", async () => {
    show({ spector: true, thread: "t1" });
    type("@Spector");
    press("Escape");
    press("Enter");
    expect(status()).toBe("What would you like to ask?");
    type(`@Spector ${"x".repeat(2_001)}`);
    press("Enter");
    expect(status()).toBe("A question can be up to 2,000 characters.");
    expect(onAsk).not.toHaveBeenCalled();
    type("@Spector where does this stand?");
    press("Enter");
    expect(onAsk).toHaveBeenCalledExactlyOnceWith("where does this stand?", false);
  });

  it("is a message like any other where Spector is switched off", () => {
    show();
    type("@");
    expect(options()).not.toContain("SpectorAnswers only you");
    type("@Spector who has 5.1?");
    press("Enter");
    expect(onSend).toHaveBeenCalledOnce();
  });
});
