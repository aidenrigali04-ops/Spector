import { describe, expect, it } from "vitest";
import { parseInquiry, splitParties } from "./intake";

const ID = "6b1f0c1e-3c1a-4c8e-9a51-0f2a8f1d2b3c";
const ok = { id: ID, kind: "person", name: " Theo Barnes ", email: "theo@example.com", phone: "", summary: "My deposit.", otherParties: "" };

describe("parseInquiry", () => {
  it("trims and keeps what was given", () => {
    expect(parseInquiry({ ...ok, otherParties: "Granite Lettings\n\n granite lettings \nJo" })).toEqual({
      ok: true,
      inquiry: { id: ID, kind: "person", name: "Theo Barnes", email: "theo@example.com", phone: null, summary: "My deposit.", otherParties: ["Granite Lettings", "Jo"] },
    });
  });

  it("needs a name, a reason and a way to reach them", () => {
    expect(parseInquiry({ ...ok, name: "", email: "", summary: " " })).toEqual({
      ok: false,
      errors: {
        name: "Add your name",
        email: "Add an email or a phone number so the firm can reach you",
        summary: "Tell the firm briefly what you need help with",
      },
    });
    expect(parseInquiry({ ...ok, email: "", phone: "555 0142" }).ok).toBe(true);
  });

  it("checks the email, the phone and the number of other names", () => {
    const r = parseInquiry({ ...ok, email: "theo@", phone: "call me", otherParties: Array.from({ length: 11 }, (_, i) => `Party ${i}`).join("\n") });
    expect(r).toEqual({
      ok: false,
      errors: { email: "Enter a full email address", phone: "Enter a phone number", otherParties: "List up to 10 people or businesses" },
    });
  });

  it("refuses a form without its id, pointing at no field", () => {
    expect(parseInquiry({ ...ok, id: "nope" })).toEqual({ ok: false, errors: {} });
    expect(parseInquiry({ ...ok, kind: "robot" })).toMatchObject({ ok: false, errors: { kind: expect.any(String) } });
  });
});

describe("splitParties", () => {
  it("drops blanks, one-letter lines and repeats", () => {
    expect(splitParties("A\n Bea Long \r\nbea long\n\n")).toEqual(["Bea Long"]);
  });
});
