import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/messages/actions", () => ({}));
const { completing } = await import("./composer");
const { recordHrefs } = await import("./record-previews");

describe("completing", () => {
  const at = (s: string) => completing(s, s.length);
  it("offers people, channels and emoji for the word at the caret", () => {
    expect(at("hi @pri")).toEqual({ sign: "@", query: "pri", from: 3, to: 7 });
    expect(at("@")).toEqual({ sign: "@", query: "", from: 0, to: 1 });
    expect(at("see #bell-h")).toEqual({ sign: "#", query: "bell-h", from: 4, to: 11 });
    expect(at("ok :ta")).toEqual({ sign: ":", query: "ta", from: 3, to: 6 });
  });
  it("offers commands where the message begins, and stays out of signatures and paths", () => {
    expect(at("/re")).toEqual({ sign: "/", query: "re", from: 0, to: 3 });
    expect(at("  /")).toEqual({ sign: "/", query: "", from: 2, to: 3 });
    expect(completing("/remind me", 3)).toEqual({ sign: "/", query: "re", from: 0, to: 7 });
    for (const s of ["see /remind", "/s/", "/s/ Jane Doe", "and/or", "/remind ", "one\n/remind"]) expect(at(s)).toBeNull();
    // The caret back in a signature.
    expect(completing("/s/ Jane Doe", 2)).toBeNull();
  });
  it("stays out of emails, times, one-letter emoji and finished words", () => {
    expect(at("dana@marrow")).toBeNull();
    expect(at("at 4:10")).toBeNull();
    expect(at("so :D")).toBeNull();
    expect(at("@priya done")).toBeNull();
  });
});

describe("recordHrefs", () => {
  it("finds client and matter links once each, and leaves outside links alone", () => {
    const m = "https://app.example.com/matters/5eed0000-0000-4000-8000-00000000a771";
    expect(recordHrefs(`see ${m}, again ${m}?tab=x and https://example.com/a`)).toEqual([m]);
  });
});
