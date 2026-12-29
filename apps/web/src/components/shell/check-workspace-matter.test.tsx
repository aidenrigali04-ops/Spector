// @vitest-environment jsdom
import { useEffect, useState, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComposerChat } from "@/components/composer/composer";
import type { ChatScope } from "@/lib/chat-scope";
import type { ChatAsk } from "@/lib/composer-state";
import type { ShellApi } from "./shell-context";

/**
 * A record's Chat quick action (C1, D1): the shell's seed carries the matter or the client, and the home composer
 * starts with it as a chip, so the question opens a chat bound to it. Home's address keeps it (`?matter=`,
 * `?client=`), so a reload or Back starts with the same one.
 */

const push = vi.fn();
const refresh = vi.fn();
let pathname = "/dashboard";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => pathname }));
vi.mock("./app-frame", () => ({ AppFrame: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./chat-column", () => ({
  ChatColumn: ({ composer, notice }: { composer: ReactNode; notice?: ReactNode }) => (
    <>
      {composer}
      <div data-testid="notice">{notice}</div>
    </>
  ),
}));
let composerProps: { initialText?: string; chat?: ComposerChat } = {};
vi.mock("@/components/composer/composer", () => ({
  Composer: (props: { initialText?: string; chat?: ComposerChat }) => {
    composerProps = props;
    return null;
  },
}));
let threadMounts = 0;
let threadProps: {
  chatId: string | null;
  matter: unknown;
  client?: unknown;
  clientChat?: boolean;
  start?: { ask: ChatAsk; scope: ChatScope; onCreated: (id: string) => void };
} | null = null;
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
  pathname = "/dashboard";
  startChat.mockClear();
  push.mockClear();
  refresh.mockClear();
});

const MATTER = "5eed0000-0000-4000-8000-0000000a0001";
const CLIENT = "5eed0000-0000-4000-8000-0000000c0001";
const TWIN = "5eed0000-0000-4000-8000-0000000c0002";
const TWIN_MATTER = "5eed0000-0000-4000-8000-0000000a0002";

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

function mount(seed: ShellApi["seed"], again = false, scope?: ChatScope) {
  if (!again) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ seed } as ShellApi}>
        <MemberProvider member={{ name: "Dana Whitfield", role: "attorney", firmName: "Marrow & Lisle LLP" }}>
          <CheckWorkspace nav={{ checksOn: true, history: false, foundation: true, chatOn: true }} scope={scope} />
        </MemberProvider>
      </ShellContext.Provider>,
    ),
  );
}

describe("Chat from a matter record", () => {
  it("starts the composer with the matter as a removable chip, and the question opens a chat bound to it", async () => {
    mount({ text: "", refs: [{ kind: "matter", id: MATTER, label: "Bellhaven contract dispute", clientId: CLIENT }], key: 2 });
    expect(composerProps.chat?.matter).toEqual({ id: MATTER, name: "Bellhaven contract dispute", clientId: CLIENT, locked: false });
    const ask: ChatAsk = { text: "What is due next?", mode: "quick", document: null, matterId: MATTER };
    const scope: ChatScope = { kind: "matter", matter: { id: MATTER, name: "Bellhaven contract dispute" }, clientId: CLIENT };
    await act(async () => void (await composerProps.chat!.onAsk(ask, scope)));
    // The chat opens in place, bound to the matter; it is made by the thread as the question goes (chat-thread tests).
    expect(threadProps).toMatchObject({ chatId: null, matter: { id: MATTER, name: "Bellhaven contract dispute" }, client: null });
    expect(threadProps!.start).toMatchObject({ ask, scope });
    expect(push).not.toHaveBeenCalled();
    const pushState = vi.spyOn(window.history, "pushState");
    act(() => threadProps!.start!.onCreated("c9"));
    expect(pushState).toHaveBeenCalledWith(null, "", "/chats/c9");
    pushState.mockRestore();
  });

  it("a seed with nothing (New chat) starts with no chip", () => {
    mount({ text: "Draft ", refs: [], key: 3 });
    expect(composerProps.chat?.matter ?? null).toBeNull();
    expect(composerProps.chat?.client ?? null).toBeNull();
    expect(composerProps.initialText).toBe("Draft ");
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
    await act(async () => void (await composerProps.chat!.onAsk(ask, { kind: "unfiled" })));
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
    pathname = "/dashboard";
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
    await act(async () => void (await composerProps.chat!.onAsk(ask, { kind: "unfiled" })));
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

describe("a client who declined AI use", () => {
  afterEach(() => vi.unstubAllGlobals());
  const NOTICE = "This client declined AI use.";

  it("is said under the box as soon as they're chosen, and not once they aren't", async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(async (url) => Response.json({ notice: url === `/api/chats/choice?matter=${MATTER}` ? NOTICE : null }));
    vi.stubGlobal("fetch", fetched);
    const settle = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
    const said = () => [...document.querySelectorAll('[data-testid="notice"]')].at(-1)!.textContent;
    mount({ text: "", refs: [], key: 0 }, false, { kind: "matter", matter: { id: MATTER, name: "Lease renewal" }, clientId: CLIENT });
    await settle();
    expect(said()).toContain(NOTICE);
    mount({ text: "", refs: [], key: 0 }, true, { kind: "client", client: { id: TWIN, name: "Someone else" } });
    await settle();
    expect(fetched).toHaveBeenLastCalledWith(`/api/chats/choice?client=${TWIN}`, expect.anything());
    expect(said()).not.toContain(NOTICE);
    fetched.mockClear();
    mount({ text: "", refs: [], key: 0 }, true, { kind: "unfiled" });
    await settle();
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("Chat from a client record (D1)", () => {
  it("keeps the client as the composer's chip, and the question opens a chat bound to the client", async () => {
    mount({ text: "About Bellhaven Holdings: ", refs: [{ kind: "client", id: CLIENT, label: "Bellhaven Holdings" }], key: 11 });
    expect(composerProps.initialText).toBe("About Bellhaven Holdings: ");
    expect(composerProps.chat?.client).toEqual({ id: CLIENT, name: "Bellhaven Holdings", locked: false });
    expect(composerProps.chat?.matter ?? null).toBeNull();
    const ask: ChatAsk = { text: "What's open for them?", mode: "quick", document: null, matterId: null };
    const scope: ChatScope = { kind: "client", client: { id: CLIENT, name: "Bellhaven Holdings" } };
    await act(async () => void (await composerProps.chat!.onAsk(ask, scope)));
    expect(threadProps).toMatchObject({ chatId: null, matter: null, client: { id: CLIENT, name: "Bellhaven Holdings" }, clientChat: true });
    expect(threadProps!.start!.scope).toEqual(scope);
  });

  it("starts from the address after a reload: the client, or the second client's matter, by id", () => {
    mount({ text: "", refs: [], key: 0 }, false, { kind: "client", client: { id: TWIN, name: "Bellhaven Holdings" } });
    expect(composerProps.chat?.client).toEqual({ id: TWIN, name: "Bellhaven Holdings", locked: false });
    act(() => root?.unmount());
    composerProps = {};
    mount({ text: "", refs: [], key: 0 }, false, {
      kind: "matter",
      matter: { id: TWIN_MATTER, name: "Harbor lease" },
      clientId: TWIN,
    });
    expect(composerProps.chat?.matter).toEqual({ id: TWIN_MATTER, name: "Harbor lease", clientId: TWIN, locked: false });
    expect(composerProps.chat?.client ?? null).toBeNull();
  });

  it("keeps a matter picked in the composer in Home's address, so a reload and Back keep it", () => {
    // An earlier test's pushState really moved jsdom's address: Home's again.
    window.history.replaceState(null, "", "/dashboard");
    const replaceState = vi.spyOn(window.history, "replaceState");
    mount({ text: "", refs: [{ kind: "client", id: TWIN, label: "Bellhaven Holdings" }], key: 12 });
    act(() =>
      composerProps.chat!.onScopeChange!({ kind: "matter", matter: { id: TWIN_MATTER, name: "Harbor lease" }, clientId: TWIN }),
    );
    expect(replaceState.mock.lastCall?.slice(1)).toEqual(["", `/dashboard?matter=${TWIN_MATTER}`]);
    // The composer is drawn again (the chat opened and Back returned): it starts with the picked matter, not the seed's client.
    mount({ text: "", refs: [{ kind: "client", id: TWIN, label: "Bellhaven Holdings" }], key: 12 }, true);
    expect(composerProps.chat?.matter).toMatchObject({ id: TWIN_MATTER, clientId: TWIN });
    act(() => composerProps.chat!.onScopeChange!({ kind: "unfiled" }));
    expect(replaceState.mock.lastCall?.slice(1)).toEqual(["", "/dashboard"]);
    replaceState.mockRestore();
  });
});
