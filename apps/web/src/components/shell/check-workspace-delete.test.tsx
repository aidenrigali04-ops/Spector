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
vi.mock("@/lib/use-chat", () => ({
  handOff: () => {},
  startChat: async () => ({ ok: false, message: "" }),
}));
const events = runEvents([cite("a", "verified")]);
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({
    run: { id: "run 1", name: "Smith brief.docx", pasted: false, size: 10, mode: "quick" },
    ready: true,
    // Started in this tab: the viewer ran it.
    startedHere: true,
    phase: "done",
    starting: false,
    notice: null,
    canRetry: false,
    reset: () => {},
    view: reduceRun(events),
    events,
    documentText: null,
    live: false,
    problem: null,
  }),
}));

const { CheckWorkspace } = await import("./check-workspace");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  push.mockClear();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const buttonByText = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

async function openDelete(nav: { history: boolean }) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <CheckWorkspace
        runId="run 1"
        nav={{ checksOn: true, history: nav.history, foundation: false, chatOn: false }}
      />,
    ),
  );
  act(() => buttonByText("Delete")!.click());
  await flush();
}

describe("deleting a check from its page", () => {
  it("asks first, deletes, then goes to History", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await openDelete({ history: true });
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Delete this check?");
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => buttonByText("Delete", dialog)!.click());
    await flush();
    expect(fetchMock).toHaveBeenCalledWith("/api/checks/run%201", { method: "DELETE" });
    expect(push).toHaveBeenCalledExactlyOnceWith("/checks");
  });

  it("goes to the first screen when History is off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await openDelete({ history: false });
    act(() => buttonByText("Delete", document.querySelector('[role="dialog"]')!)!.click());
    await flush();
    expect(push).toHaveBeenCalledExactlyOnceWith("/dashboard");
  });

  it("stays on the page, with the reason, when it can't delete", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 503 })),
    );
    await openDelete({ history: true });
    act(() => buttonByText("Delete", document.querySelector('[role="dialog"]')!)!.click());
    await flush();
    expect(push).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      "Spector couldn't delete this check right now. Please try again.",
    );
  });
});
