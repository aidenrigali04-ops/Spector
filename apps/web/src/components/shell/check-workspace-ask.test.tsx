// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";
import { reduceRun } from "@spector/core";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/checks/run_1",
}));
vi.mock("./app-frame", () => ({
  AppFrame: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("./chat-column", () => ({
  ChatColumn: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/composer/composer", () => ({ Composer: () => null }));
vi.mock("@/components/results/answer-card", () => ({ AnswerCard: () => <p>answer</p> }));
vi.mock("@/components/results/sent-line", () => ({ SentLine: () => null }));
let finish: (v: { ok: true; id: string }) => void = () => {};
const startChat = vi.fn(() => new Promise<{ ok: true; id: string }>((r) => (finish = r)));
vi.mock("@/lib/use-chat", () => ({ handOff: () => {}, startChat }));
const events = runEvents([cite("a", "verified")]);
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({
    run: { id: "run 1", name: "Smith brief.docx", pasted: true, size: 10, mode: "quick" },
    ready: true,
    startedHere: true,
    phase: "done",
    starting: false,
    notice: null,
    canRetry: false,
    reset: () => {},
    view: reduceRun(events),
    events,
    documentText: "The brief.",
    live: false,
    problem: null,
  }),
}));

const { CheckWorkspace } = await import("./check-workspace");
const { MemberProvider } = await import("./member");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const askButton = () =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === "Ask about this document",
  )!;

describe("Ask about this document", () => {
  it("opens one chat on a fast double click, and is disabled while it opens", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <MemberProvider
          member={{ name: "Priya Natarajan", role: "paralegal", firmName: "Marrow & Lisle LLP" }}
        >
          <CheckWorkspace
            runId="run 1"
            nav={{ checksOn: true, history: false, foundation: false, chatOn: true }}
          />
        </MemberProvider>,
      ),
    );
    act(() => {
      askButton().click();
      askButton().click();
    });
    expect(startChat).toHaveBeenCalledTimes(1);
    expect(askButton().disabled).toBe(true);
    await act(async () => finish({ ok: true, id: "c1" }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/chats/c1");
  });
});
