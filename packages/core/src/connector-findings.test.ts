import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONNECTOR_INSTRUCTION, connectorFindings, spectorWording } from "./connector-findings";
import type { CitationView, RunView } from "./run-view";

const view = (status: RunView["status"], citations: CitationView[]): RunView => ({
  status,
  citations,
  counts: { verified: 0, caution: 0, unverified: 0, out_of_coverage: 0, pending: 0 },
  ticks: [],
});
const pass = { outcome: "pass", reason: "Matches." } as const;
const verified: CitationView = {
  id: "c1",
  rawText: "Brown v. Board of Education, 347 U.S. 483 (1954)",
  sourceLabel: "Brown v. Board of Education",
  checks: { existence: pass, metadata: pass },
  badge: "verified",
};
const misquoted = (evidenceText?: string): CitationView => ({
  id: "c2",
  rawText: "Marbury v. Madison, 5 U.S. 137, 177 (1803)",
  quotedText: "It is the duty of the judicial department to say what the law is.",
  checks: {
    existence: pass,
    quote_fidelity: { outcome: "fail", reason: "The quote does not match the opinion.", evidenceText, quotedText: "It is the duty of the judicial department to say what the law is." },
  },
  badge: "unverified",
});
const AT = "2026-12-27T12:00:00Z";

describe("connectorFindings", () => {
  it("reports a verified citation with no fix", () => {
    const out = connectorFindings(view("done", [verified]), AT);
    expect(out.state).toBe("finished");
    expect(out.findings).toHaveLength(1);
    expect(out.findings[0]).toMatchObject({ citation: verified.rawText, status: "Verified", reason: null, source: "Brown v. Board of Education" });
    expect(out.findings[0]!.fix).toBeUndefined();
    expect(out.findings[0]!.checks).toContainEqual({ check: "Case exists", result: "passed", reason: "Matches." });
    expect(out.instruction).toBe(CONNECTOR_INSTRUCTION);
    expect(out.summary).toContain("1 verified");
  });

  it("gives the source's exact text as the fix for a misquote, and none when the source text is not known", () => {
    const source = "It is emphatically the province and duty of the judicial department to say what the law is.";
    const fixed = connectorFindings(view("done", [misquoted(source)]), AT).findings[0]!;
    expect(fixed.status).toBe("Mismatch");
    expect(fixed.fix).toEqual({ kind: "quote", replace: "It is the duty of the judicial department to say what the law is.", replaceWith: source });
    expect(fixed.reason).toBe("The quote does not match the opinion.");
    expect(connectorFindings(view("done", [misquoted()]), AT).findings[0]!.fix).toBeUndefined();
  });

  it("offers no fix for a quote the lawyer altered on purpose (an omission or a bracket): the nearest passage would undo it", () => {
    const source = "It is emphatically the province and duty of the judicial department to say what the law is.";
    for (const quoted of ["It is … the duty of the judicial department", "It is ... the duty", "[I]t is the duty of the judicial department", "the duty . . . to say"]) {
      const c = misquoted(source);
      c.quotedText = quoted;
      c.checks.quote_fidelity!.quotedText = quoted;
      const f = connectorFindings(view("done", [c]), AT).findings[0]!;
      expect(f.fix).toBeUndefined();
      expect(f.checks.find((k) => k.check === "Quote matches")!.evidence).toBe(source);
    }
  });

  it("tells the assistant to show the lawyer every quote it changes", () => {
    expect(CONNECTOR_INSTRUCTION).toContain("show the lawyer the old and the new wording");
    expect(CONNECTOR_INSTRUCTION).not.toContain("exactly as given");
    // What the assistant adds is the assistant's, and Spector gives no filing verdict (seen live, 2026-12-29).
    expect(CONNECTOR_INSTRUCTION).toContain("is yours and not checked by Spector: label it so");
    expect(CONNECTOR_INSTRUCTION).toContain("Spector gives no verdict on whether a document is ready to file");
  });

  it("never reads as verified before the engine decides: a citation with no badge is Not finished", () => {
    const pending: CitationView = { id: "c3", rawText: "Roe v. Wade, 410 U.S. 113 (1973)", checks: { existence: pass } };
    const out = connectorFindings(view("running", [verified, pending]), AT);
    expect(out.state).toBe("running");
    expect(out.findings.map((f) => f.status)).toEqual(["Verified", "Not finished"]);
    expect(out.summary).toBe("Still checking: 1 of 2 citations done.");
  });

  it("a stopped or failed run says it is incomplete", () => {
    const pending: CitationView = { id: "c3", rawText: "Roe v. Wade, 410 U.S. 113 (1973)", checks: {} };
    for (const status of ["failed", "stopped"] as const) {
      const out = connectorFindings(view(status, [verified, pending]), AT);
      expect(out.summary).toMatch(/^This check did not finish\./);
      expect(out.findings.find((f) => f.citation === pending.rawText)!.status).toBe("Not finished");
    }
  });

  it("reports what a source could not answer as Unchecked, with the reason", () => {
    const unchecked: CitationView = {
      id: "c4",
      rawText: "Smith v. Jones, 12 F.4th 345 (9th Cir. 2021)",
      checks: { existence: { outcome: "out_of_coverage", reason: "The case law source could not be reached." } },
      badge: "out_of_coverage",
    };
    const f = connectorFindings(view("done", [unchecked]), AT).findings[0]!;
    expect(f.status).toBe("Unchecked");
    expect(f.reason).toBe("The case law source could not be reached.");
    expect(f.checks[0]).toMatchObject({ result: "unchecked" });
  });

  it("puts problems first once the run has finished", () => {
    const out = connectorFindings(view("done", [verified, misquoted("x")]), AT);
    expect(out.findings.map((f) => f.status)).toEqual(["Mismatch", "Verified"]);
  });

  it("names no assistant or model provider (core stays neutral)", () => {
    const source = readFileSync(new URL("./connector-findings.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/chatgpt|claude|cursor|openai|anthropic/i);
  });

  it("speaks as Spector: no supplier of case law is named in a reason, a source or the summary", () => {
    expect(spectorWording("Found in CourtListener")).toBe("Found in Spector's case law");
    expect(spectorWording("Found in Caselaw Access Project")).toBe("Found in Spector's case law");
    expect(spectorWording("No negative treatment found in CourtListener as of 2027-01-02")).toBe("No negative treatment found in Spector's case law as of 2027-01-02");
    expect(spectorWording("Treatment couldn't be checked: this case isn't in CourtListener's citation index")).toBe("Treatment couldn't be checked: this case isn't in Spector's citation index");
    expect(spectorWording("2 later opinions that cite this case couldn't be read in full. Read them in CourtListener")).toBe("2 later opinions that cite this case couldn't be read in full. Read them before relying on this case");
    expect(spectorWording("Spector's hourly allowance of CourtListener requests for this check is used up")).toBe("Spector's hourly allowance of case-law lookups for this check is used up");
    expect(spectorWording("CourtListener and the Caselaw Access Project did not answer")).toBe("Spector's case law and Spector's case law did not answer");
    expect(spectorWording("The quote matches the opinion word for word")).toBe("The quote matches the opinion word for word");
    const found = { ...verified, sourceLabel: "CourtListener", checks: { existence: { outcome: "pass" as const, reason: "Found in CourtListener" } } };
    const out = connectorFindings(view("done", [found]), AT);
    expect(JSON.stringify(out)).not.toMatch(/CourtListener|Caselaw Access/);
    expect(out.findings[0]!.source).toBe("Spector's case law");
  });

});
