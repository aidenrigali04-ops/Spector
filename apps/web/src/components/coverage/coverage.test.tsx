// @vitest-environment jsdom
import { NOT_A_CITATOR } from "@spector/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoverageBody, FIXTURE_LINE, FIXTURE_TEXT_LINE } from "./coverage-body";

const FACTS = { max: 150, cap: 50, days: 30, fixture: false, history: true, membersKept: false };

function render(facts = FACTS): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = renderToString(<CoverageBody {...facts} />);
  return root;
}

const headings = (root: HTMLElement) => [...root.querySelectorAll("h2")].map((h) => h.textContent);

describe("What Spector checks", () => {
  it("has the intro and the five headings, and no h1 (the frame carries the title)", () => {
    const root = render();
    expect(root.querySelectorAll("h1")).toHaveLength(0);
    expect(root.querySelector("[data-page-intro]")?.textContent).toBe(
      "Spector finds the case citations in a brief and checks each one against public court records. It shows what it compared and why. A person still needs to read the cases.",
    );
    expect(headings(root)).toEqual(["What it checks", "What the results mean", "What it doesn't check", "Limits", "Where your text goes"]);
  });

  it("lists the six checks, then says Spector is not a citator", () => {
    const text = render().textContent!;
    for (const line of [
      "The case exists at the volume and page cited.",
      "The case name, year and court match the record.",
      "A pin cite falls inside the case.",
      "Quoted words appear in the opinion.",
      "The case supports what the brief cites it for.",
      "Signs the case was overruled or questioned.",
    ]) {
      expect(text).toContain(line);
    }
    expect(text).toContain(NOT_A_CITATOR);
  });

  it("explains the six results, each with its badge", () => {
    const root = render();
    const rows = [...root.querySelectorAll("[data-result-row]")];
    expect(rows.map((r) => r.textContent)).toEqual([
      "VerifiedEvery check that ran passed.",
      "Needs reviewA check couldn't decide, or found something a person should read.",
      "Not foundNo case was found at that citation.",
      "MismatchThe case exists, but a detail doesn't match: the name, year, court, page or a quote.",
      "UncheckedSpector didn't check it. See below.",
      "Not finishedThe check stopped before reaching it.",
    ]);
    for (const row of rows) expect(row.querySelectorAll("svg")).toHaveLength(1);
    expect(root.querySelectorAll("[data-status]")).toHaveLength(5);
  });

  it("lists what it doesn't check", () => {
    const text = render().textContent!;
    expect(text).toContain("Statutes, regulations, court rules and record cites. They are listed and marked Unchecked.");
    expect(text).toContain("Star-page, paragraph and footnote pin cites.");
    expect(text).toContain("Quotes of fewer than four words.");
    expect(text).toContain("Whether a case is still good law in every respect.");
  });

  it("shows the configured limits as numbers", () => {
    for (const [max, cap, days] of [[150, 50, 30], [40, 7, 90]] as const) {
      const text = render({ max, cap, days, fixture: false, history: true, membersKept: false }).textContent!;
      expect(text).toContain(`Up to ${max} citations per check. The rest are marked Unchecked.`);
      expect(text).toContain(`Up to ${cap} checks a day.`);
      expect(text).toContain(`or for ${days} days.`);
    }
    expect(render().textContent).toContain("Files up to 4 MB: PDF, Word or plain text.");
    expect(render().textContent).toContain("it has not been measured.");
    expect(render().textContent).toContain("The list of overruled cases ends in June 2022. Later signs come from a search that reads up to 10 results.");
  });

  it("uses the singular for a limit of one", () => {
    const text = render({ max: 1, cap: 1, days: 1, fixture: false, history: true, membersKept: false }).textContent!;
    expect(text).toContain("Up to 1 citation per check.");
    expect(text).toContain("Up to 1 check a day.");
    expect(text).toContain("or for 1 day.");
  });

  it("says where the text goes, by role, outside fixture mode", () => {
    const text = render().textContent!;
    expect(text).toContain("To look up each citation, Spector sends the citation and case name to a public case-law database.");
    expect(text).toContain("it sends the sentences that cite each case, with passages from those opinions, to AI model providers.");
    expect(text).toContain("A copy of each check stays on this computer for History until you delete it, or for 30 days.");
    expect(text).not.toContain(FIXTURE_TEXT_LINE);
    expect(text).not.toContain(FIXTURE_LINE);
  });

  it("where there is no check store (the published site), says no copy is kept instead of History", () => {
    const text = render({ ...FACTS, history: false }).textContent!;
    expect(text).toContain("This site keeps no copy of your text and has no History yet.");
    expect(text).not.toContain("stays on this computer");
    expect(text).toContain("public case-law database");
  });

  it("with the hosted database, says members' check records are kept for History, never the text, and nothing about this computer", () => {
    const text = render({ ...FACTS, history: false, membersKept: true }).textContent!;
    expect(text).toContain(
      "When you're signed in, a record of each check (the document's name and its results, never its text) is kept for History until you delete it, or for 30 days.",
    );
    expect(text).not.toContain("keeps no copy");
    expect(text).not.toContain("stays on this computer");
    expect(render({ ...FACTS, days: 1, history: false, membersKept: true }).textContent).toContain("or for 1 day.");
  });

  it("in fixture mode, says so first and replaces the text section", () => {
    const root = render({ ...FACTS, fixture: true });
    const body = root.querySelector("[data-page-body] > div")!;
    expect(body.firstElementChild?.textContent).toBe(FIXTURE_LINE);
    expect(FIXTURE_LINE).toBe("This copy of Spector uses recorded data for testing. Its results are not real checks.");
    const text = root.textContent!;
    expect(text).toContain("This copy uses recorded data. Nothing is sent to outside services.");
    expect(text).not.toContain("public case-law database");
    expect(text).not.toContain("AI model providers");
    expect(headings(root)).toContain("Where your text goes");
  });

  it("never names a brand, provider or model, in text or markup", () => {
    for (const fixture of [false, true]) {
      const html = renderToString(<CoverageBody {...FACTS} fixture={fixture} />);
      expect(html).not.toMatch(/Lyxe|Fyse|Sylis|Anton|Claude|Gemini|Anthropic|Google|OpenAI|GPT|CourtListener|Free Law/i);
    }
  });

  it("has no button, no link and no form", () => {
    expect(render().querySelectorAll("a, button, input, form")).toHaveLength(0);
  });
});
