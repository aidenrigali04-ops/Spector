import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/messages/actions", () => ({}));
const { completing } = await import("./typing");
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
  it("stays out of emails, times and one-letter emoji", () => {
    expect(at("dana@marrow")).toBeNull();
    expect(at("at 4:10")).toBeNull();
    expect(at("so :D")).toBeNull();
    expect(at("so ::")).toBeNull();
  });
  it("takes a few words after an @, for a name that has them", () => {
    expect(at("notes on @Hale v. Ort")).toEqual({ sign: "@", query: "Hale v. Ort", from: 9, to: 21 });
    expect(at("@Hale, then @Bell & Co")).toEqual({ sign: "@", query: "Bell & Co", from: 12, to: 22 });
    expect(at("@ then")).toBeNull();
    expect(at(`@${"word ".repeat(20)}`)).toBeNull();
    expect(at("@priya\ndone")).toBeNull();
  });
  it("is done with a name once it's picked, until it's typed again", () => {
    const picks = [{ id: "m", label: "Hale" }, { id: "n", label: "Hale v. Ortiz" }];
    const on = (s: string, caret = s.length) => completing(s, caret, picks);
    expect(on("@Hale ")).toBeNull();
    expect(on("@Hale v. Ortiz please")).toBeNull();
    // The caret back in it.
    expect(on("@Hale v. Ortiz", 8)).toBeNull();
    expect(on("@Hale")).toMatchObject({ query: "Hale" });
    expect(on("@Haley")).toMatchObject({ query: "Haley" });
  });
});

describe("recordHrefs", () => {
  it("finds client and matter links once each, and leaves outside links alone", () => {
    const m = "https://app.example.com/matters/5eed0000-0000-4000-8000-00000000a771";
    expect(recordHrefs(`see ${m}, again ${m}?tab=x and https://example.com/a`)).toEqual([m]);
  });
});
