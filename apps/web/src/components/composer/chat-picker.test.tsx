// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { postTurn } from "@/lib/use-chat";
import { Composer, type ComposerChat } from "./composer";
import { atQuery, filterChats, PICK_LIMIT_COPY, type PickerChat } from "./chat-picker";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.hasPointerCapture ??= () => false;
});

const ID = {
  landlord: "11111111-1111-4111-8111-111111111111",
  trust: "22222222-2222-4222-8222-222222222222",
  memo: "33333333-3333-4333-8333-333333333333",
  lease: "44444444-4444-4444-8444-444444444444",
  current: "55555555-5555-4555-8555-555555555555",
};

const row = (id: string, title: string, updatedAt: string, matter: string | null = null, archived = false) => ({
  id,
  title,
  updatedAt,
  pinned: false,
  archived,
  owned: true,
  sharedBy: null,
  matter: matter ? { id: `m-${id}`, name: matter } : null,
});

const ACTIVE = [
  row(ID.current, "This chat", "2026-12-09T12:00:00.000Z"),
  row(ID.landlord, "Landlord agreement", "2026-12-08T12:00:00.000Z", "Bellhaven lease"),
  row(ID.trust, "Grantor trust question", "2026-12-07T12:00:00.000Z"),
  row(ID.memo, "Research memo", "2026-12-06T12:00:00.000Z"),
];
const ARCHIVED = [row(ID.lease, "Old lease draft", "2026-11-30T12:00:00.000Z", null, true)];

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function serveChats() {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      return Response.json({ chats: url.includes("archived=1") ? ARCHIVED : ACTIVE });
    }),
  );
  return urls;
}

function mount(over: Partial<ComposerChat> = {}) {
  const onAsk = vi.fn(async () => true);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Composer
          onStart={async () => true}
          onStop={() => undefined}
          starting={false}
          running={false}
          chat={{ onAsk, recall: { chatId: ID.current }, ...over }}
        />
      </TooltipProvider>,
    ),
  );
  return onAsk;
}

const field = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
const listbox = () => document.querySelector<HTMLElement>('[role=listbox][aria-label="Pick a chat"]');
const options = () => [...(listbox()?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
const tokens = () => [...document.querySelectorAll<HTMLElement>('[aria-label="Chats to use"] li')];

function type(value: string) {
  const el = field();
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.setSelectionRange(value.length, value.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(key: string) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => {
    field().dispatchEvent(e);
  });
  return e;
}

async function pickByTyping(query: string) {
  type(`${field().value}@${query}`);
  await flush();
  press("Enter");
}

describe("the @ picker", () => {
  it("@land filters recent chats to Landlord agreement, with its date and matter", async () => {
    serveChats();
    mount();
    type("Use @land");
    await flush();
    expect(listbox()).not.toBeNull();
    expect(options()).toHaveLength(1);
    expect(options()[0]!.textContent).toContain("Landlord agreement");
    expect(options()[0]!.textContent).toContain("Dec 8");
    expect(options()[0]!.textContent).toContain("Bellhaven lease");
    expect(field().getAttribute("aria-activedescendant")).toBe(options()[0]!.id);
  });

  it("lists archived chats too, and never the chat it is in", async () => {
    const urls = serveChats();
    mount();
    type("@");
    await flush();
    const titles = options().map((o) => o.textContent ?? "");
    expect(titles.some((t) => t.includes("Old lease draft"))).toBe(true);
    expect(titles.some((t) => t.includes("This chat"))).toBe(false);
    expect(urls.some((u) => u.includes("archived=1"))).toBe(true);
  });

  it("an @ inside a word is not a pick", async () => {
    serveChats();
    mount();
    type("mail me at dana@land");
    await flush();
    expect(listbox()).toBeNull();
  });

  it("Enter adds a token and removes the @query text; sending posts recall with its id", async () => {
    serveChats();
    const onAsk = mount();
    type("What did we say in @land");
    await flush();
    press("Enter");
    expect(field().value).toBe("What did we say in ");
    expect(tokens()).toHaveLength(1);
    expect(tokens()[0]!.textContent).toContain("Landlord agreement");
    expect(listbox()).toBeNull();
    type("What did we say in the landlord chat?");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith({
      text: "What did we say in the landlord chat?",
      mode: "quick",
      document: null,
      matterId: null,
      recall: [ID.landlord],
    }, { kind: "unfiled" });
    // Sent: the tokens go with that question only.
    expect(tokens()).toHaveLength(0);
  });

  it("↑ and ↓ move through the list, and a token can be removed", async () => {
    serveChats();
    mount();
    type("@");
    await flush();
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    expect(options()[1]!.getAttribute("aria-selected")).toBe("true");
    press("ArrowUp");
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    press("Enter");
    expect(tokens()[0]!.textContent).toContain("Grantor trust question");
    const remove = tokens()[0]!.querySelector<HTMLButtonElement>("button")!;
    expect(remove.getAttribute("aria-label")).toBe("Remove Grantor trust question");
    act(() => remove.click());
    expect(tokens()).toHaveLength(0);
  });

  it("Escape closes the list and keeps the text", async () => {
    serveChats();
    mount();
    type("Use @land");
    await flush();
    const e = press("Escape");
    expect(e.defaultPrevented).toBe(true);
    expect(listbox()).toBeNull();
    expect(field().value).toBe("Use @land");
    expect(tokens()).toHaveLength(0);
  });

  it("a fourth pick is refused: Up to three chats.", async () => {
    serveChats();
    const onAsk = mount();
    await pickByTyping("land");
    await pickByTyping("grant");
    await pickByTyping("research");
    expect(tokens()).toHaveLength(3);
    await pickByTyping("old");
    expect(tokens()).toHaveLength(3);
    expect(document.querySelector("[role=alert]")!.textContent).toBe(PICK_LIMIT_COPY);
    expect(PICK_LIMIT_COPY).toBe("Up to three chats.");
    type("Compare them");
    press("Enter");
    await flush();
    expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({ recall: [ID.landlord, ID.trust, ID.memo] }), { kind: "unfiled" });
  });

  it("is not offered when the composer isn't given recall", async () => {
    const urls = serveChats();
    mount({ recall: undefined });
    type("@land");
    await flush();
    expect(listbox()).toBeNull();
    expect(urls).toHaveLength(0);
  });
});

describe("picker helpers", () => {
  const chats: PickerChat[] = [
    { id: "a", title: "Landlord agreement", updatedAt: "2026-12-08T12:00:00.000Z", matterName: null, archived: false },
    { id: "b", title: "The land survey", updatedAt: "2026-12-07T12:00:00.000Z", matterName: null, archived: false },
    { id: "c", title: "Island trust", updatedAt: "2026-12-06T12:00:00.000Z", matterName: null, archived: false },
  ];

  it("matches the start of the title or of one of its words", () => {
    expect(filterChats(chats, "land", []).map((c) => c.id)).toEqual(["a", "b"]);
    expect(filterChats(chats, "", ["b"]).map((c) => c.id)).toEqual(["a", "c"]);
  });

  it("reads an @ at a word start before the caret", () => {
    expect(atQuery("Use @land", 9)).toEqual({ at: 4, text: "land" });
    expect(atQuery("a@b", 3)).toBeNull();
    expect(atQuery("@x\ny", 4)).toBeNull();
  });
});

describe("postTurn", () => {
  it("sends the picked chats as recall, as JSON and in a form", async () => {
    const calls: RequestInit[] = [];
    const fetchImpl = async (_u: string, init: RequestInit) => {
      calls.push(init);
      return new Response("");
    };
    await postTurn("c1", { text: "Q", mode: "quick", document: null, matterId: null, recall: [ID.landlord] }, undefined, fetchImpl);
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ text: "Q", mode: "quick", recall: [ID.landlord] });
    const file = new File(["x"], "a.pdf", { type: "application/pdf" });
    await postTurn("c1", { text: "Q", mode: "quick", document: { name: "a.pdf", file }, matterId: null, recall: [ID.landlord, ID.trust] }, undefined, fetchImpl);
    expect((calls[1]!.body as FormData).getAll("recall")).toEqual([ID.landlord, ID.trust]);
  });
});
