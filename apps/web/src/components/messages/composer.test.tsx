// @vitest-environment jsdom
import type { Ask, MessageFile } from "@spector/core/messages";
import { Activity, act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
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

const { completing, Composer } = await import("./composer");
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
const onCommand = vi.fn<(asked: Ask) => Promise<string | null>>();

const handle = createRef<ComposerHandle>();
/** In a conversation or, with `thread`, in one of its threads. */
const show = ({ hidden = false, memberCount = 3, thread = null as string | null } = {}) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <Activity mode={hidden ? "hidden" : "visible"}>
          <Composer
            ref={handle}
            thread={thread}
            channel={{ id: channelId, kind: "matter", title: "#bell-dispute", memberCount, canPost: true } as ChannelView}
            data={{ people: PEOPLE, channels: [{ id: "g", name: "firm-general" }], draft: null }}
            timeZone="America/New_York"
            onSend={onSend}
            onSchedule={thread ? undefined : onSchedule}
            onCommand={thread ? undefined : onCommand}
            onEditLast={() => {}}
          />
        </Activity>
      </TooltipProvider>,
    ),
  );
const field = () => document.querySelector("textarea")!;
const type = (value: string, caret = value.length) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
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

  it("turns an emoji's whole name into the emoji", () => {
    show();
    type("done :tada:");
    expect(field().value).toBe("done 🎉");
    type("at 4:10: or so:");
    expect(field().value).toBe("at 4:10: or so:");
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
