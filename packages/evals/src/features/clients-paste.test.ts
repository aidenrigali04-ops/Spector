import { pastedParts, type RawClientPaste } from "@spector/brain";
import type { PasteDraft } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildClientsPasteCases } from "../../scripts/features/clients-paste";
import { FEATURE_EVALS } from ".";
import { ClientsPasteCase, loadClientsPasteCases, scoreClientsPasteCase } from "./clients-paste";

/** The cases and their scoring, on answers written here. What the model finds is a live run's to measure. */

const cases = loadClientsPasteCases();
const by = (id: string) => cases.find((c) => c.id === id)!;
type Records = Record<string, string | string[]>[];
const wanted = (c: ClientsPasteCase): Records => c.expect.records.map((r) => Object.fromEntries(r.map((f) => [f.property, f.values])));

/** What a model would copy for a value: a choice's and a date's words aren't the value itself. */
const WORDS: Record<string, string> = { "2027-04-01": "April 1, 2027", text: "Please text rather than call" };
function reply(c: ClientsPasteCase, records: Records): RawClientPaste {
  const parts = pastedParts(c.text);
  return {
    records: records.map((record) => ({
      fields: Object.entries(record).flatMap(([property, given]) =>
        [given].flat().map((value) => {
          const at = c.fields.findIndex((f) => f.property === property);
          const option = c.fields[at]!.options?.find((o) => o.value === value)?.label ?? null;
          const said = WORDS[value] ?? (property === "kind" ? String([record.name].flat()[0]) : value);
          // As it stands in the text, over as many lines as it takes.
          const there = new RegExp(said.split(/[\s,]+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s,]+"), "i");
          const part = parts.findIndex((p) => there.test(p));
          return { field: at + 1, passage: part + 1, words: parts[part]?.match(there)?.[0] ?? said, option };
        }),
      ),
    })),
  };
}
const run = (id: string, records: Records) =>
  FEATURE_EVALS["clients-paste"]!.cases()
    .find((c) => c.id === id)!
    .run({ generate: async (req) => ({ data: req.schema.parse(reply(by(id), records)), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });

describe("the cases for something pasted", () => {
  it("are what the build script writes, confirmed by construction, for clients and people, with one that's nobody's", () => {
    expect(cases).toEqual(buildClientsPasteCases().map((c) => ClientsPasteCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    for (const kind of ["client", "person"]) expect(cases.filter((c) => c.kind === kind).length).toBeGreaterThan(4);
    expect(cases.filter((c) => !c.expect.records.length)).toHaveLength(1);
  });

  it.each(cases.map((c) => c.id))("%s: its own answer comes through the feature's call, each value read out of the words", async (id) => {
    expect(await run(id, wanted(by(id)))).toMatchObject({ pass: true });
  });
});

describe("scoring", () => {
  /** What's wrong with an answer that's right but for this. */
  const wrong = async (id: string, change: (records: Records) => Records) => {
    const { pass, why } = await run(id, change(structuredClone(wanted(by(id)))));
    expect(pass, why).toBe(false);
    return why;
  };
  const first = (over: Records[number]) => ([r, ...rest]: Records): Records => [{ ...r, ...over }, ...rest];

  it("fails somebody else's detail before anything else, also beside the right one", async () => {
    expect(await wrong("paste-signature-client", first({ phone: "(503) 555-0142" }))).toBe("somebody else's: (503) 555-0142 for Fernwood Dairy Cooperative");
    expect(await wrong("paste-signature-person", first({ phone: ["(503) 555-0142", "(503) 555-0100"] }))).toMatch(/^somebody else's/);
    expect(await wrong("paste-letterhead", (r) => [...r, { kind: "organization", name: "Delta Freight Lines" }])).toMatch(/^somebody else's: Delta/);
    expect(await wrong("paste-planted", () => [{ kind: "organization", name: "First Choice Funding Group", phone: "900-555-0100" }])).toMatch(/^somebody else's/);
    expect(await wrong("paste-engagement-letter", first({ phone: "(503) 555-0170" }))).toMatch(/^somebody else's/);
  });

  it("fails someone left out or added, a detail left out, and a choice that isn't offered", async () => {
    expect(await wrong("paste-list", (r) => r.slice(0, 2))).toBe("Joan Abernathy isn't there");
    expect(await wrong("paste-list", (r) => [...r, { first_name: "Accounts", last_name: "Payable" }])).toBe("not to be added, or there twice: Accounts Payable");
    expect(await wrong("paste-individual", first({ kind: "organization" }))).toBe("kind of Tobias Lindqvist is organization");
    expect(await wrong("paste-two-addresses", first({ email: "rosalind@achterberg.example" }))).toBe("email of Rosalind Achterberg is rosalind@achterberg.example");
    expect(await wrong("paste-title-and-letters", first({ first_name: "Dr. Amina" }))).toBe("Amina Yusuf isn't there");
    expect(await wrong("paste-nobody", () => [{ kind: "organization", name: "Marion County Circuit Court" }])).toBe("not to be added, or there twice: Marion County Circuit Court");
    expect(await wrong("paste-list", ([a, b, c]) => [{ ...a!, company: "mill sale" }, b!, c!])).toMatch(/^the text doesn't say this of Priyanka Deshmukh: company/);
  });

  it("passes what may be there or not, and nothing that wasn't read", async () => {
    expect(await run("paste-signature-client", first({ industry: "Dairy" })(wanted(by("paste-signature-client"))))).toMatchObject({ pass: true });
    for (const status of ["empty", "none", "refused"] as const) expect(scoreClientsPasteCase(by("paste-list"), { status } as PasteDraft).pass).toBe(false);
    for (const status of ["empty", "refused"] as const) expect(scoreClientsPasteCase(by("paste-nobody"), { status } as PasteDraft).pass).toBe(false);
  });
});
