import { describe, expect, it } from "vitest";
import { capitalized, formatFixes, usPhone } from "./data-quality";

describe("capitalized", () => {
  it("capitals each part of a name, after spaces, hyphens and apostrophes", () => {
    expect(capitalized("jordan park")).toBe("Jordan Park");
    expect(capitalized("MARY-KATE")).toBe("Mary-Kate");
    expect(capitalized("o'neil")).toBe("O'Neil");
    expect(capitalized("josé ÁLVAREZ")).toBe("José Álvarez");
  });

  it("writes legal suffixes the way firms do", () => {
    expect(capitalized("acme supply llc", { suffixes: true })).toBe("Acme Supply LLC");
    expect(capitalized("harbor & reed, llp", { suffixes: true })).toBe("Harbor & Reed, LLP");
    expect(capitalized("bellhaven marine supply inc.", { suffixes: true })).toBe("Bellhaven Marine Supply Inc.");
    expect(capitalized("north coast pc", { suffixes: true })).toBe("North Coast PC");
  });
});

describe("usPhone", () => {
  it("writes a US number as (555) 010-0142", () => {
    expect(usPhone("555.010.0142")).toBe("(555) 010-0142");
    expect(usPhone("5550100142")).toBe("(555) 010-0142");
    expect(usPhone("+1 555 010 0142")).toBe("(555) 010-0142");
    expect(usPhone("1-555-010-0142")).toBe("(555) 010-0142");
  });

  it("leaves alone what it can't be sure of", () => {
    expect(usPhone("555-0142")).toBeNull();
    expect(usPhone("+44 20 7946 0958")).toBeNull();
    expect(usPhone("(555) 010-0142 ext. 12")).toBeNull();
    expect(usPhone("call the front desk")).toBeNull();
  });
});

describe("formatFixes", () => {
  it("suggests nothing for a record that's written well", () => {
    expect(formatFixes("person", { first_name: "Jordan", last_name: "Park", email: "jordan@acme.example", phone: "(555) 010-0142", title: "General Counsel" })).toEqual([]);
    expect(formatFixes("client", { name: "IBM LLC", email: "legal@acme.example", phone: "555-0142" })).toEqual([]);
  });

  it("closes up spaces inside names, job titles and companies", () => {
    expect(formatFixes("person", { first_name: "Jordan", last_name: "Park", title: "General  Counsel", company: "Acme   Supply" })).toEqual([
      { property: "title", from: "General  Counsel", to: "General Counsel", rules: ["spacing"] },
      { property: "company", from: "Acme   Supply", to: "Acme Supply", rules: ["spacing"] },
    ]);
  });

  it("capitals a person's name written all lower case or all capitals, but not a single letter", () => {
    expect(formatFixes("person", { first_name: "JORDAN", last_name: "park" })).toEqual([
      { property: "first_name", from: "JORDAN", to: "Jordan", rules: ["capitals"] },
      { property: "last_name", from: "park", to: "Park", rules: ["capitals"] },
    ]);
    expect(formatFixes("person", { first_name: "J", last_name: "McAllister" })).toEqual([]);
  });

  it("capitals a client's name only when it's all lower case", () => {
    expect(formatFixes("client", { name: "acme supply llc" })).toEqual([{ property: "name", from: "acme supply llc", to: "Acme Supply LLC", rules: ["capitals"] }]);
    expect(formatFixes("client", { name: "ACME SUPPLY" })).toEqual([]);
  });

  it("writes an email in lower case and a US phone number one way", () => {
    expect(formatFixes("client", { name: "Acme", email: "Legal@Acme.example", phone: "555.010.0142" })).toEqual([
      { property: "email", from: "Legal@Acme.example", to: "legal@acme.example", rules: ["email_case"] },
      { property: "phone", from: "555.010.0142", to: "(555) 010-0142", rules: ["phone_format"] },
    ]);
  });

  it("applies every rule in one suggestion and names each", () => {
    expect(formatFixes("person", { first_name: "MARY  KATE" })).toEqual([{ property: "first_name", from: "MARY  KATE", to: "Mary Kate", rules: ["spacing", "capitals"] }]);
  });

  it("skips empty values and ones that aren't text", () => {
    expect(formatFixes("person", { first_name: "Jordan", last_name: null, email: "", phone: 5550100142 as unknown as string })).toEqual([]);
  });
});
