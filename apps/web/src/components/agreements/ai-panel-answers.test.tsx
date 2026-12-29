// @vitest-environment jsdom
import { signingSteps } from "@spector/core/agreements";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The answers in the panel beside an agreement, drawn by the chat's own cards: ai-panel.test.tsx stands something else
 * in for them, and once an answer that quoted the agreement took the whole page down.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/agreements/a1" }));
vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({ approveFactAction: vi.fn() }));
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ templatesForNewAgreement: vi.fn(async () => ({ templates: [], describes: false })) }));
vi.mock("@/components/agreements/new-agreement-dialog", () => ({ NewAgreementDialog: () => null }));

const { default: AiPanel } = await import("./ai-panel");
const { TooltipProvider } = await import("../ui");
type Props = ComponentProps<typeof AiPanel>;

const NOW = "2026-12-14T15:00:00Z";
const QUOTE = "Either of us may end this at any time, in writing.";
const CLIFFORD = "Helvering v. Clifford, 309 U.S. 331 (1940)";
const agreement = {
  id: "a1",
  title: "Engagement letter",
  status: "draft",
  client_id: "c1",
  client_name: "Bellhaven Marine Supply",
  matter_id: null,
  matter_title: null,
  owner_id: "u-dana",
  owner_name: "Dana Okafor",
  template_name: null,
  signing_order: true,
  sent_at: null,
  expires_at: null,
  completed_at: null,
  voided_at: null,
  content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: QUOTE }] }] },
  variables: {},
  fields: [],
  recipients: [],
  me: null,
  approval: { status: null, approver_id: null, approver_name: null, requested_at: null, decided_at: null, current: false, approver_can_decide: false },
  events: [],
  outbox: [],
} as unknown as Props["agreement"];

/** The reader's chat on it, already read: one question, and an answer resting on this. */
const kept = (source: object, checked: object) =>
  Object.assign(Promise.resolve(null), {
    status: "fulfilled",
    value: {
      id: "chat-9",
      messages: [
        { id: "u1", role: "user", content: { text: "How does it end?", slash: null, mode: "quick", document: { name: "Engagement letter" } } },
        {
          id: "m1",
          role: "assistant",
          content: {
            kind: "answer",
            final: true,
            answer: { bottomLine: "Either side can end it.", why: [{ point: "It says so.", source }], missing: [], nextStep: "", notInRecord: false },
            sources: [{ type: "source", item: "why", index: 0, ...checked }],
            suggestions: [],
          },
        },
      ],
    },
  }) as unknown as Props["kept"];

const onShowWords = vi.fn();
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
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const show = (chat: Props["kept"]) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <AiPanel
          agreement={agreement}
          kept={chat}
          steps={signingSteps({ ...agreement, unready: false }, { id: "u-dana" }, new Date(NOW), "America/New_York")}
          todos={[]}
          timeZone="America/New_York"
          now={NOW}
          chatOn
          asked={1}
          modal={false}
          hidden={false}
          toPassOn={0}
          settle={async () => true}
          onFix={vi.fn()}
          onPass={vi.fn()}
          onShowWords={onShowWords}
          onClose={onClose}
        />
      </TooltipProvider>,
    ),
  );
const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === text)!;
const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));

describe("an answer beside an agreement", () => {
  it("that quotes it is drawn, and its words are shown on the page", () => {
    show(kept({ kind: "document", quote: QUOTE }, { citation: null, quote: "exact" }));
    expect(document.body.textContent).toContain("Either side can end it.");
    act(() => button("From the document").click());
    expect(onShowWords).toHaveBeenCalledExactlyOnceWith(QUOTE);
  });

  it("that rests on a case opens its check here, and goes back to the chat where it was", async () => {
    show(kept({ kind: "case", citation: CLIFFORD, quote: null }, { citation: { id: "c0", rawText: CLIFFORD, checks: {}, badge: "verified" }, quote: null }));
    const cited = document.querySelector<HTMLElement>("[data-testid=source-line] button")!;
    const sources = () => document.querySelector("[aria-label=Sources]");
    expect(sources()).toBeNull();
    cited.focus();
    act(() => cited.click());
    expect(sources()!.textContent).toContain("Helvering v. Clifford");
    expect(cited.closest("[hidden]")).not.toBeNull();

    act(() => button("Back to the chat").click());
    await frame();
    expect(sources()).toBeNull();
    expect(document.activeElement).toBe(cited);

    // Escape goes back one step at a time.
    act(() => cited.click());
    const escape = () => act(() => void document.querySelector("aside")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    escape();
    expect(sources()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
