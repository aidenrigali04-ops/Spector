// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { StoredMessage } from "@/lib/chat-turns";
import { handOff } from "@/lib/use-chat";
import { ChatThread } from "./chat-thread";
import { contextLineText } from "./context-line";

const push = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({ approveFactAction: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/chats/c1", useRouter: () => ({ push }) }));
const agreementTemplates = vi.hoisted(() => vi.fn(async () => ({ templates: [], describes: false })));
const agreementDialog = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ templatesForNewAgreement: agreementTemplates }));
vi.mock("@/components/agreements/new-agreement-dialog", () => ({
  NewAgreementDialog: (props: { open: boolean }) => {
    agreementDialog(props);
    return props.open ? <div role="dialog">New agreement</div> : null;
  },
}));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia = ((query: string) => ({
    matches: query.includes("min-width: 1024px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

const CLIFFORD = "Helvering v. Clifford, 309 U.S. 331 (1940)";
const ANSWER = {
  bottomLine: "Yes. A grantor who keeps control can be taxed.",
  why: [{ point: "The rule.", source: { kind: "case", citation: CLIFFORD, quote: null } }],
  missing: [],
  nextStep: "Attach the trust instrument.",
  notInRecord: false,
};

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  push.mockReset();
});

function mount(
  messages: StoredMessage[],
  over: {
    matter?: { id: string; name: string } | null;
    client?: { id: string; name: string } | null;
    chatId?: string;
    title?: string | null;
    strict?: boolean;
    summary?: string | null;
    summaryThrough?: string | null;
    menu?: { owned: boolean; sharedBy: string | null; pinned: boolean; archived: boolean };
  } = {},
) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const Wrap = over.strict
    ? StrictMode
    : ({ children }: { children: ReactNode }) => <>{children}</>;
  act(() =>
    root!.render(
      <Wrap>
        <TooltipProvider>
          <ChatThread
            chatId={over.chatId ?? "c1"}
            title={over.title === undefined ? "Is a grantor taxed?" : over.title}
            messages={messages}
            matter={over.matter ?? null}
            client={over.client ?? null}
            filedChecks={1}
            summary={over.summary ?? null}
            summaryThrough={over.summaryThrough ?? null}
            nav={{ checksOn: true, history: true, chatOn: true }}
            {...(over.menu ? { menu: over.menu } : {})}
          />
        </TooltipProvider>
      </Wrap>,
    ),
  );
}
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("ChatThread", () => {
  it("says under the box that the client declined AI use, and asks nothing for a chat that is only read", async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(async (url) => Response.json(url.includes("/choice") ? { notice: "This client declined AI use." } : { chats: [] }));
    vi.stubGlobal("fetch", fetched);
    mount([]);
    await flush();
    expect(fetched.mock.calls.map(([url]) => url)).toContain("/api/chats/choice?chat=c1");
    expect([...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent)).toContain("This client declined AI use.");
    act(() => root?.unmount());
    fetched.mockClear();
    mount([], { menu: { owned: false, sharedBy: "Sam Reyes", pinned: false, archived: false } });
    await flush();
    expect(fetched.mock.calls.some(([url]) => url.includes("/choice"))).toBe(false);
  });

  it("/send-for-signature opens a new agreement for the chat's client, on its matter, and asks nothing", async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(async () => Response.json({ chats: [] }));
    vi.stubGlobal("fetch", fetched);
    const matter = { id: "m1", name: "Bellhaven lease renewal" };
    const client = { id: "k1", name: "Bellhaven Marine Supply Inc." };
    mount([], { matter, client });
    const field = document.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => {
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "/send");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    await flush();
    expect(document.querySelector('[role="dialog"]')?.textContent).toBe("New agreement");
    expect(agreementDialog).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, initialClient: client, initialMatter: "m1" }),
    );
    expect(field.value).toBe("");
    expect(fetched.mock.calls.some(([url]) => String(url).endsWith("/messages"))).toBe(false);
  });

  it("shows stored messages on reload: the question as sent, the answer with each source's stored status", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([
      {
        id: "u1",
        role: "user",
        content: { text: "Is a grantor taxed?", slash: null, mode: "quick", document: null },
      },
      {
        id: "a1",
        role: "assistant",
        content: {
          kind: "answer",
          answer: ANSWER,
          sources: [
            {
              type: "source",
              item: "why",
              index: 0,
              citation: { id: "c0", rawText: "309 U.S. 331", checks: {}, badge: "verified" },
              quote: null,
            },
          ],
          final: true,
        },
      },
    ]);
    const turn = document.querySelector("[data-testid=chat-turn]")!;
    expect(turn.textContent).toContain("Is a grantor taxed?");
    expect(turn.querySelector("[data-testid=bottom-line]")!.textContent).toBe(ANSWER.bottomLine);
    expect(turn.querySelector("[data-testid=source-status]")!.textContent).toBe("Verified");
    expect(turn.textContent).toContain("1 source checked");
  });

  it("is called by its first question while it has no name of its own, whatever is asked next", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    const asked = (id: string, text: string): StoredMessage => ({ id, role: "user", content: { text, slash: null, mode: "quick", document: null } });
    mount([asked("u1", "Email Marcus about the lease"), asked("u2", "Make it shorter")], { title: null });
    expect(document.querySelector("h1")!.textContent).toBe("Email Marcus about the lease");
  });

  it("a stored question shows its names, and what it read is there for the next one and in the Document tab", async () => {
    const lease = { id: "5eed0000-0000-4000-8000-0000000d0c03", name: "Lease amendment", part: null };
    const memo = { id: "5eed0000-0000-4000-8000-0000000d0c02", name: "Notice memo, Cure", part: "Cure" };
    const text = "What is the rent in Lease amendment?";
    const sent: unknown[] = [];
    const opened: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("/api/composer/documents/")) {
          opened.push(url);
          if (url.endsWith("0d0c02")) return Response.json({ id: memo.id, title: "Notice memo", text: "Notice\nTen days.\nCure\nThirty days.", words: 6, parts: [{ title: "Cure", level: 1, from: 17, to: 34 }] });
          return Response.json({ id: lease.id, title: "Lease amendment", text: "Base rent is $18.50 per square foot.", words: 7, parts: [] });
        }
        if (!url.endsWith("/messages")) return Response.json({ chats: [], checks: [] });
        sent.push(JSON.parse(String(init!.body)));
        return new Response(new ReadableStream());
      }),
    );
    const QUOTE = "Base rent is $18.50 per square foot.";
    const answered = (id: string): StoredMessage => ({
      id,
      role: "assistant",
      content: { kind: "answer", answer: { ...ANSWER, why: [{ point: "The rent.", source: { kind: "document", quote: QUOTE } }] }, sources: [{ type: "source", item: "why", index: 0, citation: null, quote: "exact" }], final: true },
    });
    mount([
      { id: "u1", role: "user", content: { text: "How long to cure?", slash: null, mode: "quick", document: null, reads: [memo] } },
      answered("a1"),
      { id: "u2", role: "user", content: { text, slash: null, mode: "quick", document: null, reads: [lease], chips: [{ kind: "document", id: lease.id, label: "Lease amendment", date: null, time: null, part: null, at: 20 }] } },
      answered("a2"),
    ]);
    await flush();
    const [first, second] = document.querySelectorAll("[data-testid=chat-turn]");
    expect(first!.querySelector(".smart-chip")).toBeNull();
    expect(second!.querySelector<HTMLAnchorElement>("a.smart-chip")!.getAttribute("href")).toBe(`/docs/${lease.id}`);
    expect(second!.textContent).toContain(text);
    // The next question reads what the last one did, until it's taken out.
    expect(document.querySelector("[data-testid=context-chips]")!.textContent).toBe("Lease amendment");
    expect(document.querySelector("[data-testid=composer-status]")!.textContent).toBe("Reads Lease amendment · Quick");
    expect(opened.sort()).toEqual([`/api/composer/documents/${memo.id}`, `/api/composer/documents/${lease.id}`]);
    // A quote opens the document it came from, though this page never held it.
    await act(async () => [...second!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "From the document")!.click());
    const shown = document.querySelector("[data-testid=quote-document]")!;
    expect(shown.querySelector("mark")!.textContent).toBe(QUOTE);
    // The earlier question's is there too: the part it read, and no more of it.
    expect(shown.textContent).toContain("Thirty days.");
    expect(shown.textContent).not.toContain("Ten days.");
    const field = document.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => {
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "And the term?");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    await flush();
    expect(sent).toEqual([{ text: "And the term?", mode: "quick", reads: [lease] }]);
  });

  it("offers feedback on a finished stored answer, and not on a question still being answered", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount([
      { id: "u1", role: "user", content: { text: "Is a grantor taxed?", slash: null, mode: "quick", document: null } },
      { id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: true } },
      { id: "u2", role: "user", content: { text: "And the spouse?", slash: null, mode: "quick", document: null } },
    ]);
    const turns = document.querySelectorAll("[data-testid=chat-turn]");
    expect(turns[0]!.querySelector("[data-testid=answer-feedback]")).not.toBeNull();
    expect(turns[0]!.querySelector('button[aria-label="Good answer"]')).not.toBeNull();
    expect(turns[1]!.querySelector("[data-testid=answer-feedback]")).toBeNull();
  });

  it("offers no feedback on an answer whose checks were cut off by an error", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount([
      { id: "u1", role: "user", content: { text: "Is a grantor taxed?", slash: null, mode: "quick", document: null } },
      { id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: false } },
      { id: "e1", role: "assistant", content: { kind: "error", message: "Spector couldn't finish checking this answer." } },
    ]);
    const turn = document.querySelector("[data-testid=chat-turn]")!;
    expect(turn.textContent).toContain("Spector couldn't finish checking this answer.");
    expect(turn.querySelector("[data-testid=answer-feedback]")).toBeNull();
  });

  it("offers no next prompts on a chat shared with the member (read only)", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [], checks: [] })));
    mount(
      [
        { id: "u1", role: "user", content: { text: "Is a grantor taxed?", slash: null, mode: "quick", document: null } },
        { id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: true, suggestions: ["Draft the trust amendment"] } },
      ],
      { menu: { owned: false, sharedBy: "Dana", pinned: false, archived: false } },
    );
    expect(document.querySelector('ul[aria-label="Suggested next prompts"]')).toBeNull();
  });

  it("shows stored next prompts under the latest answer only; a click (or Enter) sends one as the next message", async () => {
    const sent: { text?: string; mode?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (!url.endsWith("/messages")) return Response.json({ chats: [], checks: [] });
        sent.push(JSON.parse(String(init.body)) as { text?: string });
        return new Response(new ReadableStream());
      }),
    );
    const answered = (id: string, suggestions: string[]): StoredMessage => ({
      id,
      role: "assistant",
      content: { kind: "answer", answer: ANSWER, sources: [], final: true, suggestions },
    });
    mount([
      { id: "u1", role: "user", content: { text: "Is a grantor taxed?", slash: null, mode: "quick", document: null } },
      answered("a1", ["Old prompt"]),
      { id: "u2", role: "user", content: { text: "And the spouse?", slash: null, mode: "quick", document: null } },
      answered("a2", ["Draft the trust amendment", "What if the grantor dies?"]),
    ]);
    const turns = document.querySelectorAll("[data-testid=chat-turn]");
    expect(turns[0]!.querySelector('ul[aria-label="Suggested next prompts"]')).toBeNull();
    const chips = [...turns[1]!.querySelectorAll<HTMLButtonElement>('ul[aria-label="Suggested next prompts"] button')];
    expect(chips.map((b) => b.textContent)).toEqual(["Draft the trust amendment", "What if the grantor dies?"]);
    expect(chips[0]!.type).toBe("button");
    await act(async () => chips[0]!.click());
    await flush();
    // It asks for a text, so it goes as if it had been typed: something to write.
    expect(sent).toEqual([{ text: "Draft the trust amendment", mode: "quick", writes: true }]);
    // The new question is on its way: no chips while it is answered.
    expect(document.querySelector('ul[aria-label="Suggested next prompts"]')).toBeNull();
    expect([...document.querySelectorAll("[data-testid=chat-turn]")].at(-1)!.textContent).toContain("Draft the trust amendment");
  });

  it("asks a question handed over from another page, and renders its events as they arrive", async () => {
    const enc = new TextEncoder();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) });
    const sent: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (!url.endsWith("/messages")) return Response.json({ chats: [], checks: [] });
        sent.push(init);
        return new Response(body);
      }),
    );
    handOff("c2", {
      ask: { text: "Is a grantor taxed?", mode: "quick", document: null, matterId: null },
    });
    mount([], { chatId: "c2" });
    await flush();
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).toContain("Spector is answering…");
    // The working mark turns beside the words while the answer is on its way.
    expect(document.querySelectorAll("[data-testid=answering] .spector-working")).toHaveLength(1);
    const line = (e: unknown) => feed.enqueue(enc.encode(JSON.stringify(e) + "\n"));
    line({ type: "routed", intent: "case_law_question" });
    line({ type: "answer", messageId: "a9", answer: ANSWER });
    await flush();
    // Streaming: one mark, now on the answer's working line.
    expect(document.querySelectorAll(".spector-working")).toHaveLength(1);
    expect(document.querySelector("[data-testid=answer-working] .spector-working")).not.toBeNull();
    expect(document.querySelector("[data-testid=source-status]")!.textContent).toBe("Checking");
    line({
      type: "source",
      item: "why",
      index: 0,
      citation: { id: "c0", rawText: "309 U.S. 331", checks: {}, badge: "verified" },
      quote: null,
    });
    await flush();
    expect(document.querySelector("[data-testid=source-status]")!.textContent).toBe("Verified");
    line({ type: "text_unchecked" });
    line({ type: "final", messageId: "a9" });
    feed.close();
    await flush();
    expect(document.body.textContent).toContain(
      "Citations in this answer's text were not checked.",
    );
    expect(document.querySelector("[data-working-mark]")).toBeNull();
  });

  it("stops the working mark the moment the answer fails", async () => {
    const enc = new TextEncoder();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/messages") ? new Response(body) : Response.json({ chats: [], checks: [] }),
      ),
    );
    handOff("c-fail", {
      ask: { text: "Is a grantor taxed?", mode: "quick", document: null, matterId: null },
    });
    mount([], { chatId: "c-fail" });
    await flush();
    expect(document.querySelectorAll(".spector-working")).toHaveLength(1);
    const line = (e: unknown) => feed.enqueue(enc.encode(JSON.stringify(e) + "\n"));
    line({ type: "answer", messageId: "a1", answer: ANSWER });
    await flush();
    expect(document.querySelectorAll(".spector-working")).toHaveLength(1);
    line({ type: "error", message: "Spector couldn't finish this answer." });
    feed.close();
    await flush();
    expect(document.querySelector("[role=alert]")!.textContent).toContain(
      "Spector couldn't finish this answer.",
    );
    expect(document.querySelector("[data-working-mark]")).toBeNull();
  });

  it("under StrictMode (next dev) a handed-over question is posted exactly once and its answer arrives", async () => {
    const enc = new TextEncoder();
    const posts: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (!url.endsWith("/messages")) return Response.json({ chats: [], checks: [] });
        posts.push({ url, init });
        const lines = [
          { type: "routed", intent: "case_law_question" },
          { type: "answer", messageId: "a1", answer: ANSWER },
          { type: "final", messageId: "a1" },
        ];
        return new Response(
          new ReadableStream({
            start: (c) => (
              lines.forEach((l) => c.enqueue(enc.encode(JSON.stringify(l) + "\n"))),
              c.close()
            ),
          }),
        );
      }),
    );
    handOff("c-strict", {
      ask: { text: "Is a grantor taxed?", mode: "quick", document: null, matterId: null },
    });
    mount([], { chatId: "c-strict", strict: true });
    await flush();
    await flush();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.init.signal?.aborted).toBe(false);
    expect(document.querySelector("[data-testid=bottom-line]")?.textContent).toBe(
      ANSWER.bottomLine,
    );
    expect(document.querySelectorAll("[data-testid=chat-turn]")).toHaveLength(1);
  });

  it("a stored refusal shows its copy and a way to try again", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([
      {
        id: "u1",
        role: "user",
        content: { text: "Q?", slash: null, mode: "quick", document: null },
      },
      {
        id: "a1",
        role: "assistant",
        content: {
          kind: "error",
          message: "Spector couldn't complete this request. Try rephrasing it.",
        },
      },
    ]);
    expect(document.querySelector("[role=alert]")!.textContent).toContain(
      "Spector couldn't complete this request. Try rephrasing it.",
    );
    expect(
      [...document.querySelectorAll("button")].some((b) => b.textContent === "Try again"),
    ).toBe(true);
  });

  it("fixes the matter chip: it can't be removed", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([], { matter: { id: "m1", name: "Bellhaven contract dispute" } });
    expect(document.body.textContent).toContain("Bellhaven contract dispute");
    expect(document.querySelector('[aria-label="Remove Bellhaven contract dispute"]')).toBeNull();
    expect(document.querySelector("[data-testid=composer-status]")!.textContent).toBe(
      "Reads Bellhaven contract dispute fact sheet · 1 filed check · Quick",
    );
  });
});

describe("contextLineText", () => {
  it("names the document, the matter's fact sheet and the filed checks", () => {
    expect(
      contextLineText({
        document: "brief.pdf",
        matter: "Bellhaven contract dispute",
        filedChecks: 1,
      }),
    ).toBe("Reads brief.pdf · Bellhaven contract dispute fact sheet · 1 filed check");
    expect(contextLineText({ document: null, matter: "Lease", filedChecks: 2 })).toBe(
      "Reads Lease fact sheet · 2 filed checks",
    );
    expect(contextLineText({ document: null, matter: null, filedChecks: 0 })).toBe(
      "Reads only this chat.",
    );
  });
});

describe("Recent with chats", () => {
  it("lists checks and chats together, newest first, at most eight", async () => {
    const { recentRows, chatName } = await import("@/components/shell/rail-recent");
    const check = (id: string, at: string) =>
      ({
        id,
        documentName: id,
        pasted: false,
        mode: "quick",
        startedAt: at,
        state: "done",
      }) as never;
    const rows = recentRows(
      [check("k1", "2026-12-06T10:00:00Z"), check("k2", "2026-12-06T08:00:00Z")],
      [
        { id: "c1", title: "Is a grantor taxed?", updatedAt: "2026-12-06T09:00:00Z" },
        { id: "c2", title: null, updatedAt: "2026-12-06T11:00:00Z" },
      ],
    );
    expect(rows.map((r) => (r.kind === "chat" ? r.chat.id : r.check.id))).toEqual([
      "c2",
      "k1",
      "c1",
      "k2",
    ]);
    expect(chatName({ id: "c2", title: null, updatedAt: "" })).toBe("New chat");
  });
});

describe("fix round 1: layout, scrolling and the quoted passage", () => {
  it("the composer sits below the thread's scroll area, never inside or over it, and a new answer scrolls into view", async () => {
    // Only the thread's own scroller moves: scrollIntoView would also slide the clipped shell frame up.
    const intoView = vi.fn();
    Element.prototype.scrollIntoView = intoView;
    const moved: Element[] = [];
    HTMLElement.prototype.scrollTo = function (this: HTMLElement) {
      moved.push(this);
    } as typeof HTMLElement.prototype.scrollTo;
    const style = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element) =>
      typeof el.className === "string" && el.className.includes("overflow-y-auto")
        ? new Proxy(style(el), { get: (t, k) => (k === "overflowY" ? "auto" : Reflect.get(t, k)) })
        : style(el),
    );
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 1000 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([
      {
        id: "u1",
        role: "user",
        content: { text: "Q?", slash: null, mode: "quick", document: null },
      },
      {
        id: "a1",
        role: "assistant",
        content: { kind: "answer", answer: ANSWER, sources: [], final: true },
      },
    ]);
    const form = document.querySelector("form")!;
    const turn = document.querySelector("[data-testid=chat-turn]")!;
    let scroller: HTMLElement | null = turn.parentElement;
    while (scroller && !scroller.className.includes("overflow-y-auto"))
      scroller = scroller.parentElement;
    expect(scroller).not.toBeNull();
    expect(scroller!.contains(form)).toBe(false);
    expect(intoView).not.toHaveBeenCalled();
    expect(moved).toEqual([scroller]);
    if (height) Object.defineProperty(HTMLElement.prototype, "scrollHeight", height);
    vi.mocked(window.getComputedStyle).mockRestore();
  });

  it("a quote row opens the Document tab with the quoted passage marked", async () => {
    const { findPassage, QuoteDocument } = await import("./quote-document");
    expect(
      findPassage("The term of this\n lease ends on 31 March 2027.", "this lease ends"),
    ).toEqual({ start: 12, end: 28 });
    expect(findPassage("Nothing here.", "this lease ends")).toBeNull();
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <QuoteDocument
          name="lease.txt"
          text={"Clause 2. The term of this lease ends on 31 March 2027. Clause 3."}
          passage="The term of this lease ends on 31 March 2027."
        />,
      ),
    );
    expect(document.querySelector("mark")!.textContent).toBe(
      "The term of this lease ends on 31 March 2027.",
    );
  });

  it("an interrupted stored answer says Not finished on the answer", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([
      {
        id: "u1",
        role: "user",
        content: { text: "Q?", slash: null, mode: "quick", document: null },
      },
      {
        id: "a1",
        role: "assistant",
        content: { kind: "answer", answer: { ...ANSWER, why: [] }, sources: [], final: false },
      },
    ]);
    expect(document.querySelector("[data-testid=answer-unfinished]")!.textContent).toContain(
      "Not finished",
    );
  });
});

describe("ChatThread, fact proposals (C5 screens)", () => {
  it("a matter chat's answer offers its proposals after final, and the composer is free before they arrive", async () => {
    const enc = new TextEncoder();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/messages") ? new Response(body) : Response.json({ chats: [], checks: [] }),
      ),
    );
    handOff("c-facts", {
      ask: { text: "When does the lease end?", mode: "quick", document: null, matterId: "m-1" },
    });
    mount([], { chatId: "c-facts", matter: { id: "m-1", name: "Harbor lease renewal" } });
    await flush();
    const line = (e: unknown) => feed.enqueue(enc.encode(JSON.stringify(e) + "\n"));
    line({ type: "answer", messageId: "a1", answer: ANSWER });
    line({ type: "final", messageId: "a1" });
    await flush();
    expect(document.body.textContent).not.toContain("Spector is answering…");
    expect(document.body.textContent).not.toContain("Add to the fact sheet?");
    line({
      type: "facts",
      proposals: [
        {
          kind: "key_date",
          label: "Lease ends",
          value: "31 March 2027",
          quote: "ends on 31 March 2027",
        },
      ],
    });
    await flush();
    const turn = document.querySelector("[data-testid=chat-turn]")!;
    expect(turn.textContent).toContain("Add to the fact sheet?");
    expect(turn.textContent).toContain("Lease ends: 31 March 2027");
  });
});

describe("ChatThread, a summarized chat (C6 screens)", () => {
  const Q = (id: string, text: string): StoredMessage => ({
    id,
    role: "user",
    content: { text, slash: null, mode: "quick", document: null },
  });
  const A = (id: string): StoredMessage => ({
    id,
    role: "assistant",
    content: { kind: "clarify", question: "Which court?" },
  });
  const button = (t: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);

  it("says nothing about a summary when the chat has none", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([Q("u1", "First?"), A("a1")]);
    expect(document.body.textContent).not.toContain("Earlier messages are summarized for Spector.");
    expect(button("Show summary")).toBeUndefined();
  });

  it("shows the notice above the older messages, and Show summary reveals and hides the summary", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([Q("u1", "First?"), A("a1"), Q("u2", "Second?"), A("a2")], {
      summary: "The member asked about the lease term.",
      summaryThrough: "2026-12-06T10:00:00.000000Z",
    });
    const notice = [...document.querySelectorAll("p")].find(
      (p) => p.textContent === "Earlier messages are summarized for Spector.",
    )!;
    expect(notice).toBeDefined();
    const firstTurn = document.querySelector("[data-testid=chat-turn]")!;
    expect(
      notice.compareDocumentPosition(firstTurn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("The member asked about the lease term.");
    const show = button("Show summary")!;
    expect(show.getAttribute("aria-expanded")).toBe("false");
    act(() => show.click());
    expect(document.body.textContent).toContain("The member asked about the lease term.");
    const hide = button("Hide summary")!;
    expect(hide).toBe(show);
    expect(hide.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(hide.getAttribute("aria-controls")!)!.textContent).toBe(
      "The member asked about the lease term.",
    );
    act(() => hide.click());
    expect(document.body.textContent).not.toContain("The member asked about the lease term.");
    expect(button("Show summary")).toBeDefined();
  });

  it("offers /remember in the chat's slash menu", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ chats: [] })),
    );
    mount([Q("u1", "First?"), A("a1")]);
    const el = document.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => {
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        el,
        "/rem",
      );
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual([
      "/rememberRemember this for later answers",
    ]);
  });
});

/** Home's first question, opened in place (owner, 2026-12-08: no frozen frame, no remount, no jump). */
describe("ChatThread started from Home", () => {
  const ASK = { text: "What does res judicata mean, in one sentence?", mode: "quick" as const, document: null, matterId: null };

  function mountStart(onCreated: (id: string) => void, strict = false) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const Wrap = strict ? StrictMode : ({ children }: { children: ReactNode }) => <>{children}</>;
    act(() =>
      root!.render(
        <Wrap>
          <TooltipProvider>
            <ChatThread chatId={null} start={{ ask: ASK, scope: { kind: "unfiled" }, onCreated }} title={null} messages={[]} matter={null} filedChecks={0} nav={{ checksOn: true, history: true, chatOn: true }} />
          </TooltipProvider>
        </Wrap>,
      ),
    );
  }

  /** `fetch` with the chat's creation held until `made` is called, and the turn's stream fed by `line`. */
  function serve() {
    const enc = new TextEncoder();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) });
    let made!: (r: Response) => void;
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url === "/api/chats" && init?.method === "POST") return new Promise<Response>((r) => (made = r));
        if (url.endsWith("/messages")) return new Response(body);
        return Response.json({ chats: [], checks: [] });
      }),
    );
    return { calls, made: (r: Response) => made(r), line: (e: unknown) => feed.enqueue(enc.encode(JSON.stringify(e) + "\n")), close: () => feed.close() };
  }

  it("left before the chat exists (Back, New chat): the chat is still made, and the page isn't told", async () => {
    const io = serve();
    const created = vi.fn();
    mountStart(created);
    await flush();
    expect(io.calls.filter((c) => c === "POST /api/chats")).toHaveLength(1);
    act(() => root!.unmount());
    root = undefined;
    await act(async () => io.made(Response.json({ id: "c-late" })));
    await flush();
    expect(created).not.toHaveBeenCalled();
  });

  it("shows the question and Spector answering in the first frame, before the chat exists", () => {
    serve();
    mountStart(() => {});
    const turn = document.querySelector("[data-testid=chat-turn]")!;
    expect(turn.textContent).toContain(ASK.text);
    expect(turn.querySelector("[data-testid=answering]")!.textContent).toContain("Spector is answering…");
    // The composer is docked under the thread, waiting: one send at a time.
    expect(document.querySelectorAll("[data-testid=chat-turn]")).toHaveLength(1);
  });

  it("makes the chat once (StrictMode too), then asks the question in it and streams the answer, with no remount", async () => {
    const io = serve();
    const created = vi.fn();
    mountStart(created, true);
    await flush();
    const sentLine = document.querySelector("[data-testid=chat-turn]")!;
    expect(io.calls.filter((c) => c === "POST /api/chats")).toHaveLength(1);
    await act(async () => io.made(Response.json({ id: "c-new" })));
    await flush();
    expect(created).toHaveBeenCalledWith("c-new");
    expect(io.calls).toContain("POST /api/chats/c-new/messages");
    io.line({ type: "routed", intent: "general" });
    io.line({ type: "text_delta", text: "Res judicata bars " });
    await flush();
    expect(document.querySelector("[data-testid=general-text]")!.textContent).toBe("Res judicata bars ");
    // The same nodes throughout: the turn was never unmounted and drawn again.
    expect(document.querySelector("[data-testid=chat-turn]")).toBe(sentLine);
    io.close();
  });

  it("a chat that couldn't be made shows why on the turn, and Try again makes it again", async () => {
    const io = serve();
    mountStart(() => {});
    await flush();
    await act(async () => io.made(Response.json({ error: "Spector couldn't start a chat. Please try again." }, { status: 503 })));
    await flush();
    expect(document.querySelector("[role=alert]")!.textContent).toContain("Spector couldn't start a chat. Please try again.");
    const again = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Try again"))!;
    act(() => again.click());
    await flush();
    expect(io.calls.filter((c) => c === "POST /api/chats")).toHaveLength(2);
  });
});

describe("ChatThread, the \"Using:\" chip (chat recall)", () => {
  const LANDLORD = "11111111-1111-4111-8111-111111111111";
  const TRUST = "22222222-2222-4222-8222-222222222222";
  const SOURCE = { conversationId: LANDLORD, messageId: "m-old", title: "Landlord agreement", matterName: null, at: "2026-12-08T12:00:00.000Z" };
  const QUESTION = "Use the landlord draft from last chat";
  const stored = (over: Record<string, unknown> = {}): StoredMessage[] => [
    { id: "u1", role: "user", content: { text: QUESTION, slash: null, mode: "quick", document: null } },
    { id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: true, recalled: SOURCE, ...over } },
  ];
  const chip = () => document.querySelector<HTMLElement>("[data-testid=recalled]");
  const swap = () => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Swap");
  const listed = (id: string, title: string) => ({ id, title, updatedAt: "2026-12-07T12:00:00.000Z", pinned: false, archived: false, owned: true, sharedBy: null, matter: null });

  it("shows the chip from the recalled event, above the answer, linking to that chat", async () => {
    const enc = new TextEncoder();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.endsWith("/messages") ? new Response(body) : Response.json({ chats: [], checks: [] }))),
    );
    handOff("c3", { ask: { text: QUESTION, mode: "quick", document: null, matterId: null } });
    mount([], { chatId: "c3" });
    await flush();
    const line = (e: unknown) => feed.enqueue(enc.encode(JSON.stringify(e) + "\n"));
    line({ type: "recalled", source: SOURCE });
    await flush();
    expect(chip()!.textContent).toContain("Using: Landlord agreement · Dec 8");
    expect(chip()!.querySelector("a")!.getAttribute("href")).toBe(`/chats/${LANDLORD}`);
    line({ type: "answer", messageId: "a9", answer: ANSWER });
    line({ type: "final", messageId: "a9" });
    feed.close();
    await flush();
    const turn = document.querySelector("[data-testid=chat-turn]")!;
    // Above the answer.
    expect(chip()!.compareDocumentPosition(turn.querySelector("[data-testid=bottom-line]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the chip after a reload, from the stored answer", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount(stored());
    expect(chip()!.textContent).toContain("Using: Landlord agreement · Dec 8");
    expect(swap()).toBeDefined();
  });

  it("Swap opens the picker; a pick resends the same question with retry and the picked chat, and the question shows once", async () => {
    const posted: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/messages")) {
          posted.push(JSON.parse(String(init!.body)) as Record<string, unknown>);
          return new Response(new ReadableStream());
        }
        if (url.startsWith("/api/chats?")) return Response.json({ chats: url.includes("archived=1") ? [] : [listed(LANDLORD, "Landlord agreement"), listed(TRUST, "Grantor trust question")] });
        return Response.json({ chats: [], checks: [] });
      }),
    );
    mount(stored(), { menu: { owned: true, sharedBy: null, pinned: false, archived: false } });
    await act(async () => swap()!.click());
    await flush();
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Find a chat"]')!;
    expect(document.activeElement).toBe(input);
    // The chat in use isn't offered again.
    const options = [...document.querySelectorAll<HTMLElement>('[aria-label="Pick a chat"] [role=option]')];
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining("Grantor trust question")]);
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    await flush();
    expect(posted).toEqual([{ text: QUESTION, mode: "quick", retry: true, recall: [TRUST] }]);
    const turns = document.querySelectorAll("[data-testid=chat-turn]");
    expect(turns).toHaveLength(1);
    expect(document.body.textContent!.split(QUESTION)).toHaveLength(2);
    // The old answer and its chip are replaced while the new one is on its way.
    expect(chip()).toBeNull();
    expect(document.querySelector('input[aria-label="Find a chat"]')).toBeNull();
  });

  it("Escape closes Swap's picker and sends nothing", async () => {
    const posted: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/messages")) posted.push(url);
        return Response.json({ chats: [], checks: [] });
      }),
    );
    mount(stored());
    await act(async () => swap()!.click());
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Find a chat"]')!;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector('input[aria-label="Find a chat"]')).toBeNull();
    expect(document.activeElement).toBe(swap());
    expect(posted).toHaveLength(0);
  });

  it("Swap after a reload keeps the question's document: the server attaches the stored one", async () => {
    const posted: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/messages")) {
          posted.push(JSON.parse(String(init!.body)) as Record<string, unknown>);
          return new Response(new ReadableStream());
        }
        if (url.startsWith("/api/chats?")) return Response.json({ chats: url.includes("archived=1") ? [] : [listed(TRUST, "Grantor trust question")] });
        return Response.json({ chats: [], checks: [] });
      }),
    );
    const [q, a] = stored();
    const withDoc = { ...q!, content: { ...(q!.content as Record<string, unknown>), document: { name: "lease.pdf", sha256: "x" } } } as StoredMessage;
    mount([withDoc, a!], { menu: { owned: true, sharedBy: null, pinned: false, archived: false } });
    await act(async () => swap()!.click());
    await flush();
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Find a chat"]')!;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    await flush();
    expect(posted).toEqual([{ text: QUESTION, mode: "quick", keepDocument: true, retry: true, recall: [TRUST] }]);
  });

  it("a shared, read-only chat shows the chip with no Swap", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [], checks: [] })));
    mount(stored(), { menu: { owned: false, sharedBy: "Dana", pinned: false, archived: false } });
    expect(chip()!.textContent).toContain("Using: Landlord agreement · Dec 8");
    expect(swap()).toBeUndefined();
  });

  it("a stored recalled source that doesn't read is dropped, and the answer still shows", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount(stored({ recalled: { title: 3 } }));
    expect(chip()).toBeNull();
    expect(document.querySelector("[data-testid=bottom-line]")!.textContent).toBe(ANSWER.bottomLine);
  });
});
