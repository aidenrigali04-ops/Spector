// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ShellContext } from "@/components/shell/shell-context";
import { TooltipProvider } from "@/components/ui";
import type { TimelineItem } from "@/server/crm/timeline";

vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({ approveFactAction: vi.fn(), addToClientContextAction: vi.fn() }));
vi.mock("@/app/(paper)/(app)/clients/activity-actions", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/chats/c1", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const { AddToClient, ADD_TO_CLIENT_COPY, COPY_COPY } = await import("./add-to-client");
const { ChatThread } = await import("./chat-thread");
const { TimelineCard } = await import("@/components/crm/timeline");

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

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const BELLHAVEN = { id: "5eed0000-0000-4000-8000-0000000c11e1", name: "Bellhaven Ltd." };
const SOURCE = { kind: "chat" as const, ref: "/chats/c1", title: "Lease review" };
const PASSAGE = "Rent is due on the first of each month.";
const notify = vi.fn();

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>{node}</TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
}

function select(el: Element) {
  const range = document.createRange();
  range.selectNodeContents(el);
  act(() => {
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(label));

describe("Add to client", () => {
  it("a selection inside an answer shows a toolbar with Add to client and Copy", () => {
    mount(
      <AddToClient source={SOURCE} conversationId="c1" messageId="m1" client={BELLHAVEN}>
        <p id="answer">{PASSAGE}</p>
      </AddToClient>,
    );
    expect(button(ADD_TO_CLIENT_COPY)).toBeUndefined();
    select(document.getElementById("answer")!);
    const toolbar = document.querySelector("[role=toolbar]");
    expect(toolbar).not.toBeNull();
    expect(button(ADD_TO_CLIENT_COPY)).toBeDefined();
    expect(button(COPY_COPY)).toBeDefined();
  });

  it("Save posts the selection and its source to the client, then says so", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    mount(
      <AddToClient source={SOURCE} conversationId="c1" messageId="m1" client={BELLHAVEN}>
        <p id="answer">{PASSAGE}</p>
      </AddToClient>,
    );
    select(document.getElementById("answer")!);
    act(() => button(ADD_TO_CLIENT_COPY)!.click());
    await flush();
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Add to client");
    expect((dialog.querySelector("textarea") as HTMLTextAreaElement).value).toBe(PASSAGE);
    expect((dialog.querySelector("input[role=combobox]") as HTMLInputElement | null)?.value ?? dialog.textContent).toContain(BELLHAVEN.name);
    act(() => button("Save")!.click());
    await flush();
    const call = fetch.mock.calls.find(([url]) => url === `/api/clients/${BELLHAVEN.id}/notes-from-chat`);
    expect(call).toBeDefined();
    expect(JSON.parse(String(call![1]!.body))).toEqual({ title: null, body: PASSAGE, conversationId: "c1", messageId: "m1" });
    expect(notify).toHaveBeenCalledWith(`Added to ${BELLHAVEN.name}`);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("a shared, read-only chat still offers it on its answers", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chats: [] })));
    mount(
      <ChatThread
        chatId="c1"
        title="Lease review"
        messages={[
          { id: "u1", role: "user", content: { text: "When is rent due?", slash: null, mode: "quick", document: null } },
          {
            id: "a1",
            role: "assistant",
            content: { kind: "answer", answer: { kind: "general", text: PASSAGE, general: true, citations: [], quotes: [] }, sources: [], final: true },
          },
        ]}
        matter={{ id: "5eed0000-0000-4000-8000-00000000a771", name: "Bellhaven contract dispute" }}
        client={BELLHAVEN}
        filedChecks={0}
        summary={null}
        summaryThrough={null}
        nav={{ checksOn: true, history: true, chatOn: true }}
        menu={{ owned: false, sharedBy: "Dana", pinned: false, archived: false }}
      />,
    );
    // The innermost element holding the answer's words.
    const answer = [...document.querySelectorAll("[data-testid=chat-turn] *")]
      .filter((el) => el.textContent?.includes("Rent is due"))
      .at(-1)!;
    select(answer);
    expect(button(ADD_TO_CLIENT_COPY)).toBeDefined();
  });
});

describe("the client timeline", () => {
  it("shows a note's chat as its source, linking back", () => {
    const item: TimelineItem = {
      kind: "note",
      id: "n1",
      at: "2026-12-09T10:00:00.000Z",
      matterId: null,
      matterNumber: null,
      personId: null,
      personName: null,
      byId: null,
      by: "Dana Okafor",
      body: PASSAGE,
      mentions: [],
      pinned: false,
      title: "Rent",
      fromChat: { conversationId: "c1", title: "Lease review" },
    };
    mount(<TimelineCard item={item} timeZone="UTC" />);
    const link = [...document.querySelectorAll("a")].find((a) => a.textContent === "From chat: Lease review");
    expect(link?.getAttribute("href")).toBe("/chats/c1");
    expect(document.body.textContent).toContain("Rent");
  });

  it("says a note came from a chat without naming one the reader can't open", () => {
    const item: TimelineItem = {
      kind: "note",
      id: "n2",
      at: "2026-12-09T10:00:00.000Z",
      matterId: null,
      matterNumber: null,
      personId: null,
      personName: null,
      byId: null,
      by: "Dana Okafor",
      body: PASSAGE,
      mentions: [],
      pinned: false,
      title: null,
      fromChat: { conversationId: null, title: null },
    };
    mount(<TimelineCard item={item} timeZone="UTC" />);
    expect(document.querySelector("a")).toBeNull();
    expect(document.body.textContent).toContain("From a chat");
  });
});
