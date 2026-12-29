// @vitest-environment jsdom
import { signingSteps, type SendTodo } from "@spector/core/agreements";
import { act, Activity, type ComponentProps, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Spector beside an agreement: what it says from the record, what a question carries, and what's left when the
 * firm's chat is off. Opening it, ⌘J and the address are the page's (agreement-page.test.tsx).
 */

const send = vi.fn<(ask: { text: string; matterId: string | null; document: { name: string; text: string } }) => Promise<boolean>>(async () => true);
const started = vi.fn(async (scope: object) => ({ ok: true, id: "chat-new", scope }));
const used = vi.fn<(id: string | (() => Promise<string>), stored: { question: string }[]) => void>();
const retry = vi.fn();
let chat = { turns: [] as object[], busy: false };
vi.mock("@/lib/use-chat", () => ({
  StartChatError: class extends Error {},
  startChat: started,
  useChat: (id: string | (() => Promise<string>), stored: { question: string }[]) => {
    used(id, stored);
    return { ...chat, turns: chat.turns.length ? chat.turns : stored, send, retry, swap: vi.fn(), stop: vi.fn() };
  },
}));
/** What's said before anyone types, by what a question would be about. */
const choice = vi.fn<(about: { kind: string; id: string } | null) => string | null>(() => null);
vi.mock("@/lib/use-client-choice", () => ({ useClientChoice: choice }));
const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../chat/chat-thread", async () => {
  const { usePreview } = await import("../shell/preview-state");
  const ChatTurn = ({ turn, onRetry }: { turn: { question: string }; onRetry: () => void }) => {
    const { openCitation } = usePreview();
    return (
      <p data-testid="turn">
        {turn.question} <button onClick={onRetry}>Try again</button> <button onClick={() => openCitation("cite-1")}>Open the source</button>
      </p>
    );
  };
  return { ChatTurn, startCheckFrom: vi.fn() };
});
vi.mock("../results/source-view", () => ({ SourceView: () => <p>The source</p> }));

const { default: AiPanel, ASKING_OFF_COPY, ASK_LABEL } = await import("./ai-panel");
const { TooltipProvider } = await import("../ui");
const { ShellContext } = await import("../shell/shell-context");
const SHELL = { notify: vi.fn() } as unknown as ContextType<typeof ShellContext>;
type Props = ComponentProps<typeof AiPanel>;

const NOW = "2026-12-14T15:00:00Z";
const marcus = { id: "marcus", name: "Marcus Hale", email: "marcus@example.com", role: "signer", status: "pending", role_key: "client", signing_order: 1, viewed_at: null, completed_at: null, in_app: false };
const agreement = (over: object = {}) =>
  ({
    id: "a1",
    title: "Engagement letter",
    status: "draft",
    client_id: "c1",
    client_name: "Bellhaven Marine Supply",
    matter_id: "m1",
    matter_title: "Harbor lease",
    owner_id: "u-dana",
    owner_name: "Dana Okafor",
    template_name: "Engagement letter",
    signing_order: true,
    sent_at: null,
    expires_at: null,
    completed_at: null,
    voided_at: null,
    content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "We act for you in the lease." }] }] },
    variables: {},
    fields: [],
    recipients: [marcus],
    me: null,
    approval: { status: null, approver_id: null, approver_name: null, requested_at: null, decided_at: null, current: false, approver_can_decide: false },
    events: [{ id: "e1", kind: "created", at: "2026-12-14T13:00:00Z", actor_label: "Dana Okafor", details: {}, ip: null }],
    outbox: [],
    ...over,
  }) as unknown as Props["agreement"];

const onFix = vi.fn();
const onPass = vi.fn();
const onClose = vi.fn();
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
  chat = { turns: [], busy: false };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

/** `away`: another page is on screen, and Next keeps this one, hidden, for the browser's Back. */
const show = ({ away = false, onShowWords = vi.fn(), ...over }: Partial<Props> & { away?: boolean } = {}) => {
  const a = over.agreement ?? agreement();
  const steps = signingSteps({ ...a, unready: (over.todos ?? []).length > 0 }, { id: "u-dana" }, new Date(NOW), "America/New_York");
  act(() =>
    root.render(
      <TooltipProvider>
        <Activity mode={away ? "hidden" : "visible"}>
          <ShellContext.Provider value={SHELL}>
          <AiPanel agreement={a} steps={steps} todos={[]} timeZone="America/New_York" now={NOW} chatOn asked={1} modal={false} hidden={false} toPassOn={0} settle={async () => true} onFix={onFix} onPass={onPass} onShowWords={onShowWords} onClose={onClose} {...over} />
          </ShellContext.Provider>
        </Activity>
      </TooltipProvider>,
    ),
  );
};
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text || b.getAttribute("aria-label") === text)!;
const stands = () => document.querySelector("[aria-label='Where it stands']")!;
const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (on: Element, init: KeyboardEventInit) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

/** The reader's chat on it, already read. */
const kept = (id: string, ...questions: string[]) =>
  Object.assign(Promise.resolve(null), {
    status: "fulfilled",
    value: { id, messages: questions.map((text, i) => ({ id: `q${i}`, role: "user", content: { text, slash: null, mode: "quick", document: null } })) },
  }) as unknown as Props["kept"];
const questions = () => [...document.querySelectorAll("[data-testid=turn]")].map((t) => t.firstChild!.textContent);

describe("the chat that stays with the agreement", () => {
  it("is there when the panel opens, and goes on", () => {
    show({ kept: kept("chat-9", "Is anything missing?", "How does it end?") });
    expect(questions()).toEqual(["Is anything missing?", "How does it end?"]);
    expect(used.mock.lastCall![0]).toBe("chat-9");
    expect(document.querySelector("a[href='/chats/chat-9']")).not.toBeNull();
    expect(button("Explain this in plain words")).toBeUndefined();
    // Read again as the page refreshes: the same chat goes on, and another one never takes its place.
    show({ kept: kept("chat-9", "Is anything missing?", "How does it end?", "Asked on its own page") });
    expect(used.mock.lastCall![1]).toHaveLength(3);
    show({ kept: kept("chat-8", "An older one") });
    expect(used.mock.lastCall![0]).toBe("chat-9");
    expect(used.mock.lastCall![1]).toHaveLength(0);
  });

  it("is read again when Back shows the page as it was left: it may have gone on elsewhere", () => {
    const read = kept("chat-9", "Is anything missing?");
    show({ kept: read });
    expect(router.refresh).not.toHaveBeenCalled();
    show({ kept: read, away: true });
    expect(router.refresh).not.toHaveBeenCalled();
    show({ kept: read });
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("with no chat yet, there's nothing to read again", () => {
    show();
    show({ away: true });
    show();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("is made with the first question, by the agreement alone", async () => {
    show();
    const make = used.mock.lastCall![0] as () => Promise<string>;
    await act(async () => expect(await make()).toBe("chat-new"));
    expect(started).toHaveBeenCalledExactlyOnceWith({ kind: "agreement", agreementId: "a1" });
    expect(document.querySelector("a[href='/chats/chat-new']")).not.toBeNull();
  });

  it("New chat starts over, with what was being typed and the keyboard still there", () => {
    show();
    expect(button("New chat")).toBeUndefined();
    const before = kept("chat-9", "Is anything missing?");
    act(() => root.render(null));
    show({ kept: before });
    type("And the fee?");
    act(() => button("New chat").click());
    expect(questions()).toEqual([]);
    expect(typeof used.mock.lastCall![0]).toBe("function");
    expect(box().value).toBe("And the fee?");
    expect(document.activeElement).toBe(box());
    expect(button("Explain this in plain words")).toBeDefined();
  });

  it("can't start over while a question is being answered", () => {
    chat = { turns: [{ id: "t1", question: "Is anything missing?", reply: { kind: "none" } }], busy: true };
    show();
    expect(button("New chat").disabled).toBe(true);
  });
});

describe("Spector beside an agreement", () => {
  it("says who made it and the step it's on", () => {
    show();
    expect(document.querySelector("aside")!.textContent).toContain("Dana Okafor made it from Engagement letter · 2h ago");
    expect(stands().textContent).toMatch(/^Step 1 of \d · Draft/);
  });

  it("lists what's left before it can be sent, each with where it's put right", () => {
    const todos: SendTodo[] = [
      { problem: "Add someone who signs.", fix: "recipients" },
      { problem: "Fee.HourlyRate is empty.", fix: "variables", variable: "Fee.HourlyRate" },
    ];
    show({ todos });
    expect(stands().textContent).toContain("2 things are left before it can be sent:");
    expect(stands().textContent).toContain("Hourly rate is empty. Fill it in");
    act(() => button("Fill it in").click());
    expect(onFix).toHaveBeenCalledWith(todos[1]);
    show({ todos: Array.from({ length: 9 }, (_, i) => ({ problem: `Value ${i} is empty.`, fix: "variables" as const })) });
    expect(stands().querySelectorAll("li")).toHaveLength(7);
    expect(stands().textContent).toContain("and 3 more");
  });

  it("counts the approval it waits for, so filling in the rest never looks like enough", async () => {
    const todos: SendTodo[] = [{ problem: "Fee.Retainer is empty.", fix: "variables", variable: "Fee.Retainer" }];
    const approval = { status: "pending", approver_id: "u-priya", approver_name: "Priya Natarajan", requested_at: NOW, decided_at: null, current: true, approver_can_decide: true, mine: false };
    show({ todos, agreement: agreement({ approval }) });
    expect(stands().textContent).toContain("2 things are left before it can be sent:");
    expect([...stands().querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Retainer is empty. Fill it in", "Waiting for Priya Natarajan to approve it."]);
    await act(async () => button("Is anything missing from it?").click());
    expect(send.mock.calls[0]![0].document.text).toContain("Before it can be sent:\n- Fee.Retainer is empty.\n- Waiting for Priya Natarajan to approve it.");
    show({ todos, agreement: agreement({ approval: { ...approval, status: "changes" } }) });
    expect(stands().textContent).toContain("Priya Natarajan asked for changes.");
    // Their own approval comes after the rest: what changes once it's approved has to be approved again.
    show({ todos, agreement: agreement({ approval: { ...approval, mine: true } }) });
    expect([...stands().querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Retainer is empty. Fill it in", "Then it needs your approval."]);
    // Nothing else left: its step says it.
    show({ agreement: agreement({ approval }) });
    expect(stands().querySelector("li")).toBeNull();
    expect(stands().textContent).toMatch(/^Step \d of \d/);
  });

  it("offers the links that wait to be passed on", () => {
    show({ toPassOn: 2 });
    expect(stands().textContent).toContain("2 links wait for you to pass on.");
    act(() => button("Pass them on").click());
    expect(onPass).toHaveBeenCalledOnce();
  });

  it("asks with the agreement as it reads now, under its matter, and empties the box", async () => {
    show();
    expect(document.activeElement).toBe(box());
    type("  Is anything missing?  ");
    await press(box(), { key: "Enter", shiftKey: true });
    expect(send).not.toHaveBeenCalled();
    await press(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledOnce();
    const ask = send.mock.calls[0]![0];
    expect(ask).toMatchObject({ text: "Is anything missing?", matterId: "m1", document: { name: "Engagement letter" } });
    expect(ask.document.text).toContain("We act for you in the lease.");
    expect(ask.document.text).not.toContain("marcus@example.com");
    expect(box().value).toBe("");
  });

  it("suggests questions until one is asked, and waits while one is answered", async () => {
    show();
    await act(async () => button("What could the client object to?").click());
    expect(send.mock.calls[0]![0].text).toBe("What could the client object to?");
    chat = { turns: [{ id: "t1", question: "What could the client object to?", reply: { kind: "none" } }], busy: true };
    show();
    expect(document.querySelectorAll("[data-testid=turn]")).toHaveLength(1);
    expect(button("What could the client object to?")).toBeUndefined();
    expect(button("Stop answering")).toBeDefined();
    type("And this?");
    await press(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledOnce();
    expect(box().value).toBe("And this?");
  });

  it("leaves a half-typed question alone when a suggestion is picked", async () => {
    show();
    type("What about the ret");
    await act(async () => button("Explain this in plain words").click());
    expect(send).toHaveBeenCalledOnce();
    expect(box().value).toBe("What about the ret");
  });

  it("tries again with the agreement as it reads now", () => {
    chat = { turns: [{ id: "t1", question: "Is anything missing?", reply: { kind: "error" } }], busy: false };
    show();
    show({ agreement: agreement({ content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "We act for you in the sale." }] }] } }) });
    act(() => button("Try again").click());
    expect(retry).toHaveBeenCalledWith("t1", { name: "Engagement letter", text: expect.stringContaining("in the sale") });
  });

  it("keeps the keyboard in it when the button it was on goes", async () => {
    for (const modal of [false, true]) {
      chat = { turns: [], busy: false };
      show({ modal });
      const picked = button("How does it end?") ?? button("Is anything missing from it?");
      act(() => picked.focus());
      await act(async () => picked.click());
      chat = { turns: [{ id: "t1", question: "Is anything missing from it?", reply: { kind: "none" } }], busy: true };
      show({ modal });
      expect(picked.isConnected).toBe(false);
      expect(document.activeElement).toBe(modal ? document.querySelector("[role=dialog]") : box());
    }
    // Never taken from the page: a click there, then an answer arrives.
    const outside = document.body.appendChild(document.createElement("button"));
    act(() => outside.focus());
    outside.remove();
    chat = { ...chat, busy: false };
    show();
    expect(document.activeElement).toBe(document.body);
  });

  it("takes the keyboard when it covers the page, however it was opened, and leaves it alone beside one", () => {
    show({ asked: 0 });
    expect(document.activeElement).toBe(document.body);
    show({ asked: 0, modal: true });
    expect(document.activeElement).toBe(document.querySelector("[role=dialog]"));
  });

  it("still says where it stands when the firm's chat is off, and that questions aren't open", () => {
    show({ chatOn: false });
    expect(stands().textContent).toContain("Draft");
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.querySelector("aside")!.textContent).toContain(ASKING_OFF_COPY);
    expect(button("Is anything missing from it?")).toBeUndefined();
  });

  it("says before anyone types that Spector can't answer about a client who said no, on the chat it's asked in", () => {
    choice.mockImplementation((about) => (about ? "This client declined AI use." : null));
    show();
    expect(document.body.textContent).toContain("This client declined AI use.");
    expect(choice).toHaveBeenLastCalledWith({ kind: "client", id: "c1" });
    show({ chatOn: false });
    expect(choice).toHaveBeenLastCalledWith(null);
    choice.mockImplementation(() => null);
  });

  it("closes on Escape, and over the page on a phone keeps Tab inside", async () => {
    show({ modal: true });
    const panel = document.querySelector("[role=dialog]")!;
    expect(panel.getAttribute("aria-modal")).toBe("true");
    // Not the box: a phone's keyboard would cover what it says.
    expect(document.activeElement).toBe(panel);
    type("x");
    button("Send").focus();
    await press(button("Send"), { key: "Tab" });
    expect(document.activeElement).toBe(button("Close Spector"));
    await press(button("Close Spector"), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(button("Send"));
    await press(box(), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("is named for what it's on", () => {
    show();
    expect(box().getAttribute("aria-label")).toBe(ASK_LABEL);
    expect(document.getElementById(document.querySelector("aside")!.getAttribute("aria-labelledby")!)!.textContent).toBe("Spector on this agreement");
  });

  it("proofreads a draft when that's what is asked, in place of the chat, and New chat takes the list away", async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(async () => Response.json({ proof: { status: "checked", fixes: [], next: null, skipped: [] }, reads: { values: {}, roles: {} } }));
    vi.stubGlobal("fetch", fetched);
    const proof = { editor: null, why: null, onShow: vi.fn() };
    show({ agreement: agreement({ status: "draft" }), proof });
    type("Fix the typos");
    await press(box(), { key: "Enter" });
    await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/agreements/a1/proofread"]);
    expect(box().value).toBe("");
    expect(document.querySelector("[aria-label='Check the text']")!.textContent).toContain("Spector found nothing to fix.");
    // Where Spector doesn't proofread, there's nothing to press.
    show({ agreement: agreement({ status: "draft" }), proof: null });
    expect(document.querySelector("[aria-label='Check the text']")).toBeNull();
  });

  it("shows what a check finds, not the source that was open over the chat, wherever it was asked for", async () => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    vi.stubGlobal("fetch", async () => (await wait(20), Response.json({ proof: { status: "checked", fixes: [], next: null, skipped: [] }, reads: { values: {}, roles: {} } })));
    chat = { busy: false, turns: [{ id: "t1", question: "Who pays?", reply: { kind: "answer", final: true, sources: {}, mentions: [{ citation: { id: "cite-1" } }] } }] };
    const props = { agreement: agreement(), proof: { editor: null, why: null, onShow: vi.fn() } };
    show(props);
    const checks = () => document.querySelector("[aria-label='Check the text']")!;
    for (const ask of [
      () => (type("Fix the typos"), press(box(), { key: "Enter" })),
      () => show({ ...props, proofAsks: 1 }),
    ]) {
      await act(async () => button("Open the source").click());
      expect(document.querySelector("[aria-label='Sources']")).not.toBeNull();
      await ask();
      await act(() => wait(10));
      await act(() => wait(30));
      expect(document.querySelector("[aria-label='Sources']")).toBeNull();
      expect(checks().closest("[hidden]")).toBeNull();
      expect(checks().textContent).toContain("Spector found nothing to fix.");
    }
  });

  it("finds a draft's loose ends, or what goes in its blanks, when that's what is asked, listed beside its proofread", async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(async (url) =>
      Response.json({ ...(url.endsWith("improve") ? { found: { status: "checked", gaps: [], template: null } } : url.endsWith("fill") ? { fill: { status: "no_blanks", signing: 0, skipped: [] }, notRead: [] } : { proof: { status: "checked", fixes: [], next: null, skipped: [] } }), reads: { values: {}, roles: {} } }),
    );
    vi.stubGlobal("fetch", fetched);
    const host = { editor: null, why: null, onShow: vi.fn() };
    show({ agreement: agreement(), proof: host, improve: { ...host, toText: vi.fn(), onWrite: null, values: {} }, fill: host });
    for (const words of ["Check the cross-references", "Fix the typos", "Fill in what's missing"]) {
      type(words);
      await press(box(), { key: "Enter" });
      await act(async () => void (await new Promise((done) => setTimeout(done, 5))));
    }
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/agreements/a1/improve", "/api/agreements/a1/proofread", "/api/agreements/a1/fill"]);
    expect(send).not.toHaveBeenCalled();
    const says = (name: string) => document.querySelector(`[aria-label='${name}']`)?.textContent;
    expect(says("Improve it")).toContain("Spector found no loose ends.");
    expect(says("Check the text")).toContain("Spector found nothing to fix.");
    expect(says("Fill in the blanks")).toContain("There's no blank to fill in this agreement.");
    // Where none of them is on, those words are a question like any other.
    show({ agreement: agreement(), proof: null, improve: null, fill: null });
    expect([says("Improve it"), says("Check the text"), says("Fill in the blanks")]).toEqual([undefined, undefined, undefined]);
    type("Check the cross-references");
    await press(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledOnce();
  });
});
