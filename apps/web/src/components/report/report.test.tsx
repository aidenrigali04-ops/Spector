// @vitest-environment jsdom
import { NOT_A_CITATOR, reduceRun } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";
import { reportText, type ReportMeta } from "@/lib/report";
import { CheckReport } from "./check-report";
import { CopySummary, ReportRow } from "./copy-summary";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const META: ReportMeta = { documentName: "Smith brief.docx", mode: "thorough", state: "finished", checkedAt: "2026-12-06T10:05:00.000Z" };
const view = reduceRun(
  runEvents([
    cite("a", "verified", "Brown v. Board of Education, 347 U.S. 483 (1954)"),
    cite("b", "not_found", "Fake v. Case, 999 U.S. 1 (2001)"),
    cite("c", "partly", "Roe v. Wade, 410 U.S. 113 (1973)"),
  ]),
);

describe("the report page", () => {
  const html = renderToString(<CheckReport view={view} meta={META} checkId="run_1" fixtureMode={false} />);

  it("lists every citation with its status word, the mode, the date and the citator statement", () => {
    for (const raw of view.citations.map((c) => c.rawText)) expect(html).toContain(raw.replace(/&/g, "&amp;"));
    expect(html).toContain("Verified");
    expect(html).toContain("Not found");
    expect(html).toContain("Overruled-or-questioned check not run");
    expect(html).toContain("Thorough");
    expect(html).toContain("Dec 6, 2026");
    expect(html).toContain(NOT_A_CITATOR);
    expect(html.split(NOT_A_CITATOR).length - 1).toBe(2);
  });

  it("shows each check's label, result word and reason", () => {
    expect(html).toContain("Case exists");
    expect(html).toContain("Failed");
    expect(html).toContain("No case with this citation was found.");
  });

  it("links back to the check and prints, both hidden in print", () => {
    expect(html).toMatch(/<nav[^>]*print:hidden[^>]*>.*href="\/checks\/run_1".*Back to the check.*Print or save as PDF/);
  });

  it("says Not finished for a citation of a stopped check that has no result", () => {
    const open = reduceRun(runEvents([cite("a", "pending", "Later v. Case, 1 U.S. 1 (1990)")], { running: true }));
    const stopped = renderToString(<CheckReport view={open} meta={{ ...META, state: "stopped" }} checkId="run_1" fixtureMode={false} />);
    expect(stopped).toContain("Not finished");
    expect(stopped).toContain("Stopped Dec 6, 2026");
  });

  it("shows the not-ready line while the check is running, and no citations", () => {
    const running = renderToString(<CheckReport view={view} meta={{ ...META, state: "running", checkedAt: null }} checkId="run_1" fixtureMode={false} />);
    expect(running).toContain("The report is ready when the check finishes.");
    expect(running).not.toContain("Fake v. Case");
  });

  it("says recorded data is not real results in fixture mode only", () => {
    expect(html).not.toContain("recorded data");
    const fixture = renderToString(<CheckReport view={view} meta={META} checkId="run_1" fixtureMode />);
    expect(fixture).toContain("This copy of Spector uses recorded data for testing. These are not real results.");
  });

  it("never names a model or a provider", () => {
    expect(html).not.toMatch(/Lyxe|Fyse|Sylis|Anton|Claude|Gemini|Anthropic|Google|OpenAI/);
  });
});

describe("copy summary", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = host = null;
    vi.unstubAllGlobals();
  });

  function mount(node: React.ReactNode) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(node));
    return host;
  }
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!;

  it("writes the report text once and announces it", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mount(<CopySummary text={reportText(view, META)} />);
    await act(async () => button("Copy summary").click());
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(reportText(view, META));
    expect(document.querySelector("[role=status]")?.textContent).toBe("Summary copied");
  });

  it("says how to get the text when copying fails", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("no"))) } });
    mount(<CopySummary text="x" />);
    await act(async () => button("Copy summary").click());
    expect(document.querySelector("[role=status]")?.textContent).toBe("Couldn't copy. Open the report and select the text.");
  });

  it("the row under the answer is two quiet actions: a link to the report and the copy, with no fills", () => {
    mount(<ReportRow checkId="run_1" text="x" reportOn />);
    const link = document.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/checks/run_1/report");
    expect(link.textContent).toContain("Print or save as PDF");
    for (const el of [link, button("Copy summary")]) {
      expect(el.className).not.toMatch(/\bbg-primary\b|\bbg-secondary\b/);
      expect(el.className).toMatch(/hover:bg-accent/);
    }
  });

  it("leaves out the report link where there is no history to open it from", () => {
    mount(<ReportRow checkId="run_1" text="x" reportOn={false} />);
    expect(document.querySelector("a")).toBeNull();
    expect(button("Copy summary")).toBeTruthy();
  });
});
