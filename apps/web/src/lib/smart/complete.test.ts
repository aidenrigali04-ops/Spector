import { describe, expect, it } from "vitest";
import { completionFor, matchesQuery } from "./complete";
import { buildNames } from "./names";

const NAMES = buildNames([
  { kind: "person", id: "dana", name: "Dana Okafor", detail: null, member: true, you: true },
  { kind: "person", id: "brooke", name: "Brooke Ellison", detail: null },
  { kind: "person", id: "jose", name: "José Álvarez", detail: null },
  { kind: "client", id: "bell", name: "Bellhaven Marine Supply Inc.", detail: null },
  { kind: "matter", id: "m1", name: "Bellhaven contract dispute", detail: null, clientId: "bell", clientName: "Bellhaven Marine Supply Inc." },
  { kind: "document", id: "lease", name: "Lease amendment: Pier 4 warehouse", detail: null },
]);
const done = (text: string, fn: Parameters<typeof completionFor>[3] = "message") => {
  const c = completionFor(text, text.length, NAMES, fn);
  return c && `${text.slice(0, c.from)}[${text.slice(c.from, c.to)}|${c.rest}]`;
};

describe("finishing a name", () => {
  it("offers the rest of a name where one is expected", () => {
    expect(done("reply to br")).toBe("reply to [br|ooke Ellison]");
    expect(done("Email Da")).toBe("Email [Da|na Okafor]");
    expect(done("Email dana ok")).toBe("Email [dana ok|afor]");
    expect(done("Email Dana O")).toBe("Email [Dana O|kafor]");
    expect(done("the Bellhaven C")).toBe("the [Bellhaven C|ontract dispute]");
    expect(done("write to jose al")).toBe("write to [jose al|varez]");
    expect(done("Bill Bellh")).toBe("Bill [Bellh|aven Marine Supply Inc.]");
    expect(done("What about Broo")).toBe("What about [Broo|ke Ellison]");
    expect(done("the Bellhaven con")).toBe("the [Bellhaven con|tract dispute]");
    expect(done("review the lease am", "review")).toBe("review the [lease am|endment: Pier 4 warehouse]");
  });

  it("stays quiet when it would only be guessing", () => {
    for (const text of ["reply to b", "the broo", "the lease", "Broo", "Email Dana", "Email Dana ", "Email dana o", "Email Dana X", "bro", "a da", "", "reply to br."]) expect([text, done(text)]).toEqual([text, null]);
    expect(completionFor("Email Da and", 8, NAMES, "message")).toBeNull();
  });

  it("matches the @ list by the start of any word", () => {
    expect(matchesQuery({ name: "José Álvarez" }, "alv")).toBe(true);
    expect(matchesQuery({ name: "Bellhaven contract dispute", number: "2026-0001" }, "bell disp")).toBe(true);
    expect(matchesQuery({ name: "Bellhaven contract dispute", number: "2026-0001" }, "2026-0001")).toBe(true);
    expect(matchesQuery({ name: "Dana Okafor" }, "kaf")).toBe(false);
    expect(matchesQuery({ name: "Dana Okafor" }, "")).toBe(true);
  });
});
