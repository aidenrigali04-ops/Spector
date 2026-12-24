import { describe, expect, it } from "vitest";
import { examplesFor } from "./examples";
import { FUNCTIONS, readFunction, type FunctionId } from "./functions";
import { buildNames, NO_NAMES, type NameEntry } from "./names";
import { recognize } from "./recognize";

const ENTRIES: NameEntry[] = [
  { kind: "person", id: "dana", name: "Dana Okafor", detail: "Owner", member: true, you: true },
  { kind: "person", id: "mark", name: "Mark Whitfield", detail: null, opposed: { role: "Opposing counsel", matter: "Bellhaven contract dispute" } },
  { kind: "person", id: "sam", name: "Sam Reyes", detail: "Attorney", member: true },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "client", id: "ridge", name: "Ridgeway Holdings LLC", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: null, clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "matter", id: "m2", name: "Bellhaven lease renewal", detail: null, clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "matter", id: "m3", name: "Ridgeway acquisition review", detail: null, clientId: "ridge", clientName: "Ridgeway Holdings LLC" },
  { kind: "document", id: "memo", name: "Research memo: notice and cure", detail: null, privileged: true },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: null, clientId: "bell" },
  { kind: "document", id: "letter", name: "Demand letter to Coastline Freight", detail: null, clientId: "bell" },
];
const NOW = { date: "2026-12-23", time: "10:00" };
const ALL: ReadonlySet<FunctionId> = new Set(FUNCTIONS.map((f) => f.id));

describe("the sentences to try", () => {
  it("uses the firm's own names, and never the other side or a privileged memo", () => {
    expect(examplesFor(buildNames(ENTRIES), { now: NOW, offered: ALL }).map((e) => e.text)).toEqual([
      "Email Sam Reyes about the lease amendment",
      "Schedule a call with Sam Reyes Thursday at 2",
      "Review the demand letter for risks",
      "Research whether a 2-year non-solicit holds up",
      "Check Celotex Corp. v. Catrett, 477 U.S. 317",
      "Bill Ridgeway Holdings for unbilled time",
    ]);
  });

  it("writes to a client's contact, about their own document", () => {
    const names = buildNames([...ENTRIES, { kind: "person", id: "ellis", name: "Dana Ellis", detail: null, clientId: "ridge" }, { kind: "document", id: "list", name: "Due diligence request list", detail: null, clientId: "ridge" }]);
    expect(examplesFor(names, { now: NOW, offered: ALL })[0]).toEqual({ fn: "message", text: "Email Dana Ellis about the due diligence request list" });
  });

  it("needs no records", () => {
    const plain = examplesFor(NO_NAMES, { now: { date: "2026-12-25", time: "09:00" }, offered: new Set<FunctionId>(["citations"]) });
    expect(plain.map((e) => e.text)).toEqual([
      "Email a client to ask for their documents",
      "Schedule a call Monday at 2",
      "Review a contract for risks",
      "Research whether a 2-year non-solicit holds up",
      "Check Celotex Corp. v. Catrett, 477 U.S. 317",
      "Check for conflicts with Harbor Lane LLC",
    ]);
  });

  it("asks about a case where checking one isn't open yet", () => {
    expect(examplesFor(NO_NAMES, { now: NOW, offered: new Set<FunctionId>() })[4]).toEqual({ fn: "ask", text: "Explain Celotex Corp. v. Catrett, 477 U.S. 317" });
  });

  it("reads each as what it says it is", () => {
    for (const names of [buildNames(ENTRIES), NO_NAMES]) {
      for (const e of examplesFor(names, { now: NOW, offered: names === NO_NAMES ? new Set<FunctionId>() : ALL })) {
        // The citation is a chip only once the books are loaded.
        if (e.fn === "citations") continue;
        const plain = { scan: e.text, chips: [] };
        const found = recognize(plain, { names, now: NOW, fn: e.fn, connected: [], shelves: null, caret: -1, settled: true, about: {}, dismissed: new Set() });
        let scan = "";
        let from = 0;
        for (const f of found) {
          scan += `${e.text.slice(from, f.from)}\uFFFC`;
          from = f.to;
        }
        scan += e.text.slice(from);
        expect([e.text, readFunction({ scan, chips: found.map((f) => ({ at: 0, chip: f.chip })) })]).toEqual([e.text, e.fn]);
      }
    }
  });
});
