// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { StoredMessage } from "@/lib/chat-turns";
import { handOff } from "@/lib/use-chat";
import { ChatThread } from "./chat-thread";
import { contextLineText } from "./context-line";

const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/chats/c1", useRouter: () => ({ push }) }));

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

function mount(messages: StoredMessage[], over: { matter?: { id: string; name: string } | null; chatId?: string } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <ChatThread
          chatId={over.chatId ?? "c1"}
          title="Is a grantor taxed?"
          messages={messages}
          matter={over.matter ?? null}
          filedChecks={1}
          nav={{ checksOn: true, history: true, chatOn: true }}
        />
      </TooltipProvider>,
    ),
  );
}
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

describe("ChatThread", () => {
  it("shows stored messages on reload: the question as sent, the answer with each source's stored status", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount([
      { id: "u1", role: "user", content: { text: "Is a grantor taxed?", slash: null, mode: "quick", document: null } },
      {
        id: "a1",
        role: "assistant",
        content: {
          kind: "answer",
          answer: ANSWER,
          sources: [{ type: "source", item: "why", index: 0, citation: { id: "c0", rawText: "309 U.S. 331", checks: {}, badge: "verified" }, quote: null }],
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
    handOff("c2", { ask: { text: "Is a grantor taxed?", mode: "quick", document: null, matterId: null } });
    mount([], { chatId: "c2" });
    await flush();
    expect(sent).toHaveLength(1);
    expect(document.body.textContent).toContain("Spector is answering…");
    const line = (e: unknown) => feed.enqueue(enc.encode(JSON.stringify(e) + "\n"));
    line({ type: "routed", intent: "case_law_question" });
    line({ type: "answer", messageId: "a9", answer: ANSWER });
    await flush();
    expect(document.querySelector("[data-testid=source-status]")!.textContent).toBe("Checking");
    line({ type: "source", item: "why", index: 0, citation: { id: "c0", rawText: "309 U.S. 331", checks: {}, badge: "verified" }, quote: null });
    await flush();
    expect(document.querySelector("[data-testid=source-status]")!.textContent).toBe("Verified");
    line({ type: "text_unchecked" });
    line({ type: "final", messageId: "a9" });
    feed.close();
    await flush();
    expect(document.body.textContent).toContain("Citations in this answer's text were not checked.");
  });

  it("a stored refusal shows its copy and a way to try again", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount([
      { id: "u1", role: "user", content: { text: "Q?", slash: null, mode: "quick", document: null } },
      { id: "a1", role: "assistant", content: { kind: "error", message: "Spector couldn't complete this request. Try rephrasing it." } },
    ]);
    expect(document.querySelector("[role=alert]")!.textContent).toContain("Spector couldn't complete this request. Try rephrasing it.");
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")).toBe(true);
  });

  it("fixes the matter chip: it can't be removed", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount([], { matter: { id: "m1", name: "Bellhaven contract dispute" } });
    expect(document.body.textContent).toContain("Bellhaven contract dispute");
    expect(document.querySelector('[aria-label="Remove Bellhaven contract dispute"]')).toBeNull();
    expect(document.querySelector("[data-testid=context-line]")!.textContent).toBe("Reads Bellhaven contract dispute fact sheet · 1 filed check");
  });
});

describe("contextLineText", () => {
  it("names the document, the matter's fact sheet and the filed checks", () => {
    expect(contextLineText({ document: "brief.pdf", matter: "Bellhaven contract dispute", filedChecks: 1 })).toBe(
      "Reads brief.pdf · Bellhaven contract dispute fact sheet · 1 filed check",
    );
    expect(contextLineText({ document: null, matter: "Lease", filedChecks: 2 })).toBe("Reads Lease fact sheet · 2 filed checks");
    expect(contextLineText({ document: null, matter: null, filedChecks: 0 })).toBe("Reads only this chat.");
  });
});

describe("Recent with chats", () => {
  it("lists checks and chats together, newest first, at most eight", async () => {
    const { recentRows, chatName } = await import("@/components/shell/sidebar");
    const check = (id: string, at: string) => ({ id, documentName: id, pasted: false, mode: "quick", startedAt: at, state: "done" }) as never;
    const rows = recentRows(
      [check("k1", "2026-12-06T10:00:00Z"), check("k2", "2026-12-06T08:00:00Z")],
      [{ id: "c1", title: "Is a grantor taxed?", updatedAt: "2026-12-06T09:00:00Z" }, { id: "c2", title: null, updatedAt: "2026-12-06T11:00:00Z" }],
    );
    expect(rows.map((r) => (r.kind === "chat" ? r.chat.id : r.check.id))).toEqual(["c2", "k1", "c1", "k2"]);
    expect(chatName({ id: "c2", title: null, updatedAt: "" })).toBe("New chat");
  });
});
