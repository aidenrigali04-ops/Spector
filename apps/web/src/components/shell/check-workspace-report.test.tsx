import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";
import { reduceRun } from "@spector/core";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/" }));
vi.mock("./app-frame", () => ({ AppFrame: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./chat-column", () => ({ ChatColumn: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/composer/composer", () => ({ Composer: () => null }));
vi.mock("@/components/results/answer-card", () => ({ AnswerCard: () => <p>answer</p> }));
vi.mock("@/components/results/sent-line", () => ({ SentLine: () => null }));
vi.mock("@/lib/use-chat", () => ({ handOff: () => {}, startChat: async () => ({ ok: false, message: "" }) }));

const events = runEvents([cite("a", "verified"), cite("b", "not_found")]);
let phase: string = "done";
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({
    run: { id: "run_1", name: "Smith brief.docx", pasted: false, size: 10, mode: "quick" },
    ready: true,
    phase,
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
const nav = { checksOn: true, history: true, foundation: false, chatOn: false };

describe("the quiet row under the answer", () => {
  it("offers the report and Copy summary once the check is over", () => {
    phase = "done";
    const html = renderToString(<CheckWorkspace runId="run_1" nav={nav} />);
    expect(html).toContain('href="/checks/run_1/report"');
    expect(html).toContain("Copy summary");
  });

  it("is not there while the check is running", () => {
    phase = "checking";
    const html = renderToString(<CheckWorkspace runId="run_1" nav={nav} />);
    expect(html).not.toContain("Copy summary");
  });
});
