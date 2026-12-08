// @vitest-environment jsdom
import { NOT_A_CITATOR, reduceRun, type RunEvent, type RunView } from "@spector/core";
import { act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppFrame } from "@/components/shell/app-frame";
import { ChatColumn } from "@/components/shell/chat-column";
import { usePreviewState, type PreviewState } from "@/components/shell/preview-state";
import { AnswerCard } from "./answer-card";
import { DocumentView } from "./document-view";
import { SentLine } from "./sent-line";
import { SourceView } from "./source-view";
import { cite, runEvents, type CiteSpec } from "./test-run";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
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

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

let preview: PreviewState;

const MIX: CiteSpec[] = [
  cite("a", "verified"),
  cite("b", "partly"),
  cite("c", "mismatch"),
  cite("d", "not_found"),
  cite("e", "review"),
  cite("f", "review"),
  cite("g", "unchecked"),
];

/** Each view's events, so the card gets the log its view came from. */
const LOGS = new WeakMap<RunView, RunEvent[]>();

function viewOf(specs: CiteSpec[], opts?: { failed?: boolean; running?: boolean }): RunView {
  const events = runEvents(specs, opts);
  const view = reduceRun(events);
  LOGS.set(view, events);
  return view;
}

/** The results inside the real frame, as the home page has them. */
function Results({
  view,
  text = null,
  pasted = true,
  live = view.status === "running",
}: {
  view: RunView;
  text?: string | null;
  pasted?: boolean;
  /** False while reconnecting. */
  live?: boolean;
}) {
  const state = usePreviewState();
  useEffect(() => {
    preview = state;
  });
  const settled = view.status !== "running";
  const card = (
    <AnswerCard
      view={view}
      events={LOGS.get(view) ?? []}
      phase={
        view.status === "done"
          ? "done"
          : view.status === "failed"
            ? "incomplete"
            : live
              ? "checking"
              : "reconnecting"
      }
    />
  );
  return (
    <AppFrame
      preview={state}
      title="Pasted text"
      previewContent={{
        document: (
          <DocumentView text={text} pasted={pasted} view={view} settled={settled} live={live} />
        ),
        sources: <SourceView view={view} settled={settled} live={live} />,
      }}
    >
      <ChatColumn composer={<textarea aria-label="Brief to check" />} empty={false}>
        <SentLine text="Pasted text · 40 words · Thorough" />
        {card}
      </ChatColumn>
    </AppFrame>
  );
}

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  return host;
}

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const byText = (text: string) => buttons().find((b) => b.textContent?.trim().startsWith(text));
const press = (el: HTMLElement) =>
  act(() => {
    el.focus();
    el.click();
  });

describe("sent line", () => {
  it("shows a question as a quiet bubble with no icon, at most 80% of the column", () => {
    mount(<SentLine question text="Is the clause enforceable?" />);
    const bubble = [...document.querySelectorAll("p")].find((p) =>
      p.textContent?.includes("Is the clause enforceable?"),
    )!;
    expect(bubble.querySelector("svg")).toBeNull();
    expect(bubble.className).toContain("max-w-[80%]");
  });
});

describe("answer card", () => {
  it("shows at most three problems, most serious first, with a More control for the rest", () => {
    mount(<Results view={viewOf(MIX)} />);
    const list = document.querySelector('[data-testid="attention"]')!;
    const rows = list.querySelectorAll("li");
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain("Not found");
    expect(rows[1]!.textContent).toContain("Mismatch");
    const more = byText("More")!;
    expect(more.getAttribute("aria-expanded")).toBe("false");
    press(more);
    expect(
      document.querySelector('[data-testid="attention"]')!.querySelectorAll("li"),
    ).toHaveLength(4);
  });

  it("has exactly one primary action, Open the report", () => {
    mount(<Results view={viewOf(MIX)} />);
    const primaries = document.querySelectorAll("[data-frame-content] .bg-cta");
    expect(primaries).toHaveLength(1);
    expect(primaries[0]!.textContent).toBe("Open the report");
  });

  it("puts the bottom line first, partly verified counted as verified", () => {
    mount(<Results view={viewOf(MIX)} />);
    expect(document.querySelector('[data-testid="bottom-line"]')!.textContent).toBe(
      "2 of 7 citations verified. 4 need attention, 1 unchecked.",
    );
  });

  it("carries the citator statement on every finished run, finished or stopped", () => {
    mount(<Results view={viewOf(MIX)} />);
    expect(document.querySelector("[data-frame-content]")!.textContent).toContain(NOT_A_CITATOR);
    act(() => root!.unmount());
    document.body.innerHTML = "";
    mount(
      <Results view={viewOf([cite("a", "verified"), cite("b", "pending")], { failed: true })} />,
    );
    expect(document.querySelector("[data-frame-content]")!.textContent).toContain(NOT_A_CITATOR);
    expect(document.querySelector('[data-testid="bottom-line"]')!.textContent).toContain(
      "Not finished",
    );
  });

  it("shows progress while running, and no report button yet", () => {
    mount(
      <Results view={viewOf([cite("a", "verified"), cite("b", "pending")], { running: true })} />,
    );
    expect(document.querySelector('[data-testid="bottom-line"]')!.textContent).toBe(
      "Checking citations",
    );
    expect(byText("Open the report")).toBeUndefined();
    expect(document.querySelector("[data-frame-content]")!.textContent).not.toContain(
      NOT_A_CITATOR,
    );
  });

  it("opens a problem's citation in the Sources tab", () => {
    mount(<Results view={viewOf(MIX)} />);
    const row = document.querySelector<HTMLButtonElement>('[data-testid="attention"] button')!;
    press(row);
    expect(preview.tab).toBe("sources");
    expect(preview.selectedCitationId).toBe("d");
  });

  it("opens the report on the Document tab", () => {
    mount(<Results view={viewOf(MIX)} />);
    press(byText("Open the report")!);
    expect(preview.open).toBe(true);
    expect(preview.tab).toBe("document");
  });
});

describe("document view", () => {
  const TEXT =
    "We rely on Case A v. Other, 197 U.S. 1 (1990) and Case C v. Other, 199 U.S. 1 (1990) here.";

  function openDocument() {
    act(() => preview.show("document", { user: true }));
  }

  it("gives each citation chip an accessible name with its status word", () => {
    mount(<Results view={viewOf([cite("a", "verified"), cite("c", "mismatch")])} text={TEXT} />);
    openDocument();
    const chips = [...document.querySelectorAll<HTMLButtonElement>("[data-citation-chip]")];
    expect(chips).toHaveLength(2);
    expect(chips[0]!.getAttribute("aria-label")).toContain("Verified");
    expect(chips[1]!.getAttribute("aria-label")).toContain("Mismatch");
    // The text around the chips is the person's own text.
    expect(document.querySelector('[data-testid="document-text"]')!.textContent).toContain(
      "We rely on",
    );
  });

  it("activating a chip selects the Sources tab and moves focus to that citation's heading", () => {
    mount(<Results view={viewOf([cite("a", "verified"), cite("c", "mismatch")])} text={TEXT} />);
    openDocument();
    const chip = document.querySelectorAll<HTMLButtonElement>("[data-citation-chip]")[1]!;
    press(chip);
    expect(preview.tab).toBe("sources");
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe(
      "Sources",
    );
    const focused = document.activeElement as HTMLElement;
    expect(focused.tagName).toBe("H3");
    expect(focused.textContent).toContain("Case C v. Other");
  });

  it("opens the source with Enter too, the chip being an inline control that wraps with the text", () => {
    mount(<Results view={viewOf([cite("a", "verified"), cite("c", "mismatch")])} text={TEXT} />);
    openDocument();
    const chip = document.querySelectorAll<HTMLElement>("[data-citation-chip]")[0]!;
    expect(chip.getAttribute("role")).toBe("button");
    expect(chip.tabIndex).toBe(0);
    act(() => {
      chip.focus();
      chip.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(preview.tab).toBe("sources");
    expect((document.activeElement as HTMLElement).textContent).toContain("Case A v. Other");
  });

  it("says plainly when the text isn't kept, and still lists the citations as chips", () => {
    mount(
      <Results view={viewOf([cite("a", "verified"), cite("c", "mismatch")])} text={null} pasted />,
    );
    openDocument();
    const panel = document.querySelector('[role="tabpanel"][data-state="active"]')!;
    expect(panel.textContent).toContain("isn't kept after a refresh");
    expect(panel.querySelectorAll("[data-citation-chip]")).toHaveLength(2);
  });
});

describe("source view", () => {
  it("shows each check, the treatment's date and source, and the citator statement beside it", () => {
    mount(<Results view={viewOf([cite("a", "verified")])} />);
    act(() => preview.openCitation("a"));
    const panel = document.querySelector('[role="tabpanel"][data-state="active"]')!;
    expect(panel.textContent).toContain("Case exists");
    expect(panel.textContent).toContain("Dec 6, 2026");
    expect(panel.textContent).toContain("CourtListener");
    expect(panel.textContent).toContain(NOT_A_CITATOR);
  });

  it("marks a misquote's removed and added words without relying on colour", () => {
    mount(<Results view={viewOf([cite("c", "mismatch")])} />);
    act(() => preview.openCitation("c"));
    const del = document.querySelector("blockquote del")!;
    const ins = document.querySelector("blockquote ins")!;
    expect(del.textContent).toContain("inherently");
    expect(ins.textContent).toContain("always");
    // Struck through by the element itself; added words underlined and prefixed "+", with words for screen readers.
    expect(ins.className).toContain("underline");
    expect(ins.textContent).toContain("+");
    expect(del.querySelector(".sr-only")?.textContent).toBeTruthy();
    expect(ins.querySelector(".sr-only")?.textContent).toBeTruthy();
  });

  it("shows partly verified as Verified, with the check that didn't run", () => {
    mount(<Results view={viewOf([cite("b", "partly")])} />);
    act(() => preview.openCitation("b"));
    const panel = document.querySelector('[role="tabpanel"][data-state="active"]')!;
    expect(panel.textContent).toContain("Verified");
    expect(panel.textContent).toContain("Overruled-or-questioned check not run");
    expect(panel.textContent).not.toContain("Unchecked");
  });
});

describe("fix round 1", () => {
  const hoverCardText = async (spec: CiteSpec) => {
    mount(<Results view={viewOf([spec])} text={null} />);
    act(() => preview.show("document", { user: true }));
    const chip = document.querySelector<HTMLElement>("[data-citation-chip]")!;
    await act(async () => {
      chip.focus();
      await new Promise((r) => setTimeout(r, 0));
    });
    return [...document.querySelectorAll('[data-slot="hover-card"], [data-side]')]
      .map((n) => n.textContent)
      .join(" ");
  };

  it("puts the citator statement on a chip's card when every check passed", async () => {
    expect(await hoverCardText(cite("a", "verified"))).toContain(NOT_A_CITATOR);
  });

  it("puts the citator statement on a chip's card when the treatment check decided it", async () => {
    expect(await hoverCardText(cite("e", "review"))).toContain(NOT_A_CITATOR);
  });

  it("leaves it off a card the treatment check had nothing to do with", async () => {
    expect(await hoverCardText(cite("c", "mismatch"))).not.toContain(NOT_A_CITATOR);
  });

  it("shows no date or source for a treatment check that couldn't finish", () => {
    mount(<Results view={viewOf([cite("u", "treatment_unclear")])} />);
    act(() => preview.openCitation("u"));
    const panel = document.querySelector('[role="tabpanel"][data-state="active"]')!;
    expect(panel.textContent).not.toContain("As of");
    expect(panel.textContent).not.toContain("Source:");
    expect(panel.textContent).toContain(NOT_A_CITATOR);
  });

  it("doesn't say the case doesn't exist when it is only outside coverage", () => {
    mount(<Results view={viewOf([cite("g", "unchecked")])} />);
    act(() => preview.openCitation("g"));
    const panel = document.querySelector('[role="tabpanel"][data-state="active"]')!;
    expect(panel.textContent).not.toContain("need a case that exists");
    expect(panel.textContent).toContain("outside what Spector can check");
  });

  it("holds pending citations still while reconnecting, and only turns them while live", () => {
    const view = viewOf([cite("a", "verified"), cite("b", "pending")], { running: true });
    mount(<Results view={view} text={null} live={false} />);
    act(() => preview.show("sources", { user: true }));
    expect(document.querySelector('[role="tabpanel"][data-state="active"]')!.textContent).toContain(
      "Checking",
    );
    expect(document.querySelectorAll(".animate-spin")).toHaveLength(0);
    act(() => preview.show("document", { user: true }));
    expect(document.querySelectorAll(".animate-spin")).toHaveLength(0);
    act(() => root!.unmount());
    document.body.innerHTML = "";
    mount(<Results view={view} text={null} live />);
    act(() => preview.show("sources", { user: true }));
    expect(document.querySelectorAll(".animate-spin").length).toBeGreaterThan(0);
  });
});

describe("what is never shown", () => {
  it("renders no model or provider name anywhere in the results", () => {
    const view = viewOf(MIX);
    mount(<Results view={view} text="Case A v. Other, 197 U.S. 1 (1990)" />);
    const seen: string[] = [document.body.textContent ?? ""];
    for (const tab of ["document", "sources", "steps"] as const) {
      act(() => preview.show(tab, { user: true }));
      seen.push(document.body.textContent ?? "");
    }
    for (const id of view.citations.map((c) => c.id)) {
      act(() => preview.openCitation(id));
      seen.push(document.body.textContent ?? "");
    }
    const all = seen.join(" ");
    for (const name of [
      "anton",
      "lyxe",
      "fyse",
      "sylis",
      "claude",
      "anthropic",
      "opus",
      "sonnet",
      "haiku",
      "openai",
      "gpt",
    ]) {
      expect(all.toLowerCase()).not.toContain(name);
    }
  });
});
