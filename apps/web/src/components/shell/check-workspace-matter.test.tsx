// @vitest-environment jsdom
import { useEffect, useState, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComposerChat } from "@/components/composer/composer";
import type { ChatAsk } from "@/lib/composer-state";
import type { ShellApi } from "./shell-context";

/**
 * A record's Chat quick action (C1): the shell's seed carries the matter, and the home composer starts with
 * that matter as a chip, so the question opens a chat bound to it (`/api/chats` with `matterId`).
 */

const push = vi.fn();
const refresh = vi.fn();
let pathname = "/";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => pathname }));
vi.mock("./app-frame", () => ({ AppFrame: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./chat-column", () => ({
  ChatColumn: ({ composer }: { composer: ReactNode }) => <>{composer}</>,
}));
let composerProps: { initialText?: string; chat?: ComposerChat } = {};
vi.mock("@/components/composer/composer", () => ({
  Composer: (props: { initialText?: string; chat?: ComposerChat }) => {
    composerProps = props;
    return null;
  },
}));
let threadMounts = 0;
let threadProps: { chatId: string | null; matter: unknown; start?: { ask: ChatAsk; matter: unknown; onCreated: (id: string) => void } } | null = null;
vi.mock("@/components/chat/chat-thread", () => ({
  ChatThread: (props: NonNullable<typeof threadProps>) => {
    threadProps = props;
    useEffect(() => {
      threadMounts += 1;
    }, []);
    return null;
  },
}));
const startChat = vi.fn(async () => ({ ok: true as const, id: "c9" }));
vi.mock("@/lib/use-chat", () => ({ handOff: () => {}, startChat }));
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({ run: null, ready: true, phase: null, events: [], view: {}, reset: () => {} }),
}));

const { CheckWorkspace } = await import("./check-workspace");
const { MemberProvider } = await import("./member");
const { ShellContext } = await import("./shell-context");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  composerProps = {};
  threadProps = null;
  threadMounts = 0;
  pathname = "/";
  startChat.mockClear();
  push.mockClear();
  refresh.mockClear();
});

const MATTER = "5eed0000-0000-4000-8000-0000000a0001";

/** The shell's seed as the shell holds it: for the whole session (the holder stays mounted), until it is used (`clearSeed`). */
let shellSeed: ShellApi["seed"] = { text: "", refs: [], key: 0 };
function SeedHolder({ show }: { show: boolean }) {
  const [seed, setSeed] = useState(shellSeed);
  const clearSeed = (key: number) => setSeed((s) => (s.key === key ? { text: "", refs: [], key } : s));
  return (
    <ShellContext.Provider value={{ seed, clearSeed } as unknown as ShellApi}>
      <MemberProvider member={{ name: "Dana Whitfield", role: "attorney", firmName: "Marrow & Lisle LLP" }}>
        {show ? <CheckWorkspace nav={{ checksOn: true, history: false, foundation: true, chatOn: true }} /> : null}
      </MemberProvider>
    </ShellContext.Provider>
  );
}

function mount(seed: ShellApi["seed"], again = false) {
  if (!again) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ seed } as ShellApi}>
        <MemberProvider member={{ name: "Dana Whitfield", role: "attorney", firmName: "Marrow & Lisle LLP" }}>
          <CheckWorkspace nav={{ checksOn: true, history: false, foundation: true, chatOn: true }} />
        </MemberProvider>
      </ShellContext.Provider>,
    ),
  );
}

describe("Chat from a matter record", () => {
  it("starts the composer with the matter as a removable chip, and the question opens a chat bound to it", async () => {
    mount({ text: "", refs: [{ kind: "matter", id: MATTER, label: "Bellhaven contract dispute" }], key: 2 });
    expect(composerProps.chat?.matter).toEqual({ id: MATTER, name: "Bellhaven contract dispute", locked: false });
    const ask: ChatAsk = { text: "What is due next?", mode: "quick", document: null, matterId: MATTER };
    await act(async () => void (await composerProps.chat!.onAsk(ask, { id: MATTER, name: "Bellhaven contract dispute" })));
    // The chat opens in place, bound to the matter; it is made by the thread as the question goes (chat-thread tests).
    expect(threadProps).toMatchObject({ chatId: null, matter: { id: MATTER, name: "Bellhaven contract dispute" } });
    expect(threadProps!.start).toMatchObject({ ask, matter: { id: MATTER, name: "Bellhaven contract dispute" } });
    expect(push).not.toHaveBeenCalled();
    const pushState = vi.spyOn(window.history, "pushState");
    act(() => threadProps!.start!.onCreated("c9"));
    expect(pushState).toHaveBeenCalledWith(null, "", "/chats/c9");
    pushState.mockRestore();
  });

  it("a seed with no matter (New chat, a client) starts with no matter chip", () => {
    mount({ text: "About Bellhaven Holdings: ", refs: [{ kind: "client", id: "c1", label: "Bellhaven Holdings" }], key: 3 });
    expect(composerProps.chat?.matter ?? null).toBeNull();
    expect(composerProps.initialText).toBe("About Bellhaven Holdings: ");
  });

  it("uses the seed once: Home visited again later starts with no matter chip and no seeded text", async () => {
    shellSeed = { text: "Next steps: ", refs: [{ kind: "matter", id: MATTER, label: "Bellhaven contract dispute" }], key: 7 };
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<SeedHolder show />));
    expect(composerProps.chat?.matter?.id).toBe(MATTER);
    expect(composerProps.initialText).toBe("Next steps: ");
    // Away from Home (a chat, a record), then back through the rail's logo: the workspace mounts again.
    act(() => root!.render(<SeedHolder show={false} />));
    composerProps = {};
    act(() => root!.render(<SeedHolder show />));
    expect(composerProps.chat?.matter ?? null).toBeNull();
    expect(composerProps.initialText ?? "").toBe("");
  });

  it("keeps the opened chat mounted as the address moves to it, and Back returns to the first screen", async () => {
    mount({ text: "", refs: [], key: 4 });
    const ask: ChatAsk = { text: "What does res judicata mean?", mode: "quick", document: null, matterId: null };
    await act(async () => void (await composerProps.chat!.onAsk(ask, null)));
    expect(threadMounts).toBe(1);
    const pushState = vi.spyOn(window.history, "pushState").mockImplementation(() => {});
    act(() => threadProps!.start!.onCreated("c9"));
    // Next keeps usePathname in step with pushState: the page draws again at the chat's address.
    pathname = "/chats/c9";
    threadProps = null;
    mount({ text: "", refs: [], key: 4 }, true);
    expect(threadProps).not.toBeNull();
    expect(threadMounts).toBe(1);
    // Back: the address is Home's again, and so is the screen.
    pathname = "/";
    threadProps = null;
    mount({ text: "", refs: [], key: 4 }, true);
    expect(threadProps).toBeNull();
    expect(composerProps.chat).toBeDefined();
    expect(refresh).not.toHaveBeenCalled();
    // Forward: the chat's address again, with nothing here holding it; the page is fetched for it, as on a reload.
    pathname = "/chats/c9";
    mount({ text: "", refs: [], key: 4 }, true);
    expect(refresh).toHaveBeenCalledTimes(1);
    pushState.mockRestore();
  });

  it("a chat made after the reader left it (Back, New chat) doesn't move the address", async () => {
    mount({ text: "", refs: [], key: 5 });
    const ask: ChatAsk = { text: "What does res judicata mean?", mode: "quick", document: null, matterId: null };
    await act(async () => void (await composerProps.chat!.onAsk(ask, null)));
    const late = threadProps!.start!.onCreated;
    // The reader leaves before the chat exists: Back to a matter, here, while this page is still drawn.
    pathname = "/matters/m1";
    threadProps = null;
    mount({ text: "", refs: [], key: 5 }, true);
    expect(threadProps).toBeNull();
    const pushState = vi.spyOn(window.history, "pushState").mockImplementation(() => {});
    act(() => late("c9"));
    expect(pushState).not.toHaveBeenCalled();
    pushState.mockRestore();
  });
});
