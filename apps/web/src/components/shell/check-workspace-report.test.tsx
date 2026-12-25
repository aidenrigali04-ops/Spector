import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";
import { reduceRun, type RunEvent } from "@spector/core";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/dashboard",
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

const events = runEvents([cite("a", "verified"), cite("b", "not_found")]);
let phase: string = "done";
let stopped = false;
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({
    run: { id: "run_1", name: "Smith brief.docx", pasted: false, size: 10, mode: "quick" },
    ready: true,
    // Started in this tab: the viewer ran it.
    startedHere: true,
    phase,
    starting: false,
    notice: null,
    canRetry: false,
    reset: () => {},
    view: reduceRun(
      stopped
        ? [
            ...events,
            {
              runId: "run_1",
              seq: 99,
              at: "2026-12-06T10:00:00.000Z",
              type: "run_stopped",
            } as RunEvent,
          ]
        : events,
    ),
    events,
    documentText: null,
    live: false,
    problem: null,
  }),
}));

const rowProps = vi.fn();
vi.mock("@/components/report/copy-summary", async (importActual) => {
  const actual = await importActual<typeof import("@/components/report/copy-summary")>();
  return {
    ...actual,
    ReportRow: (props: { text: string }) => (rowProps(props), actual.ReportRow(props as never)),
  };
});

const { CheckWorkspace } = await import("./check-workspace");
const nav = { checksOn: true, history: true, foundation: false, chatOn: false };

describe("the quiet row under the answer", () => {
  it("offers the report and Copy summary once the check is over", () => {
    phase = "done";
    const html = renderToString(<CheckWorkspace runId="run_1" nav={nav} />);
    expect(html).toContain('href="/checks/run_1/report"');
    expect(html).toContain("Copy summary");
  });

  it("dates the copied summary from the check's record, the same time the report shows", () => {
    phase = "done";
    const initial = {
      id: "run_1",
      documentName: "Smith brief.docx",
      pasted: false,
      mode: "quick" as const,
      state: "finished" as const,
      startedAt: "2026-12-06T23:00:00.000Z",
      finishedAt: "2026-12-07T00:30:00.000Z",
      counts: null,
      summary: null,
    };
    renderToString(<CheckWorkspace runId="run_1" nav={nav} initial={initial} />);
    expect(rowProps.mock.lastCall![0].text).toContain("Checked Dec 7, 2026");
  });

  it("is not there while the check is running", () => {
    phase = "checking";
    const html = renderToString(<CheckWorkspace runId="run_1" nav={nav} />);
    expect(html).not.toContain("Copy summary");
    expect(html).not.toContain("Delete");
  });

  it("puts a quiet Delete beside them once the check is done or stopped", () => {
    for (const [p, isStopped] of [
      ["done", false],
      ["incomplete", true],
    ] as const) {
      phase = p;
      stopped = isStopped;
      const html = renderToString(<CheckWorkspace runId="run_1" nav={nav} />);
      expect(html, `${p} stopped=${isStopped}`).toContain("Delete");
      expect(html.indexOf("Copy summary")).toBeLessThan(html.indexOf("Delete"));
    }
    stopped = false;
  });

  it("offers no Delete when the connection was lost or the stream ended early: the check may still be running", () => {
    phase = "incomplete";
    stopped = false;
    const html = renderToString(<CheckWorkspace runId="run_1" nav={nav} />);
    expect(html).toContain("Copy summary");
    expect(html).not.toContain("Delete");
  });

  it("offers no Delete where there is no store to delete from", () => {
    phase = "done";
    const html = renderToString(
      <CheckWorkspace runId="run_1" nav={{ ...nav, checksOn: false, history: false }} />,
    );
    expect(html).not.toContain("Delete");
  });
});
