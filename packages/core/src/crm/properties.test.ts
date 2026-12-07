import { describe, expect, it } from "vitest";
import { checkProperty, isEditable } from "./properties";

const ok = (value: unknown) => ({ ok: true, value });
const no = (message: string) => ({ ok: false, message });

describe("checkProperty", () => {
  it("trims text, and an emptied property is cleared", () => {
    expect(checkProperty("client", "practice_area", "  Real estate  ")).toEqual(ok("Real estate"));
    expect(checkProperty("client", "practice_area", "   ")).toEqual(ok(null));
    expect(checkProperty("client", "address", " 400 Harbor Street\nSuite 12 ")).toEqual(ok("400 Harbor Street\nSuite 12"));
    expect(checkProperty("client", "industry", "x".repeat(81))).toEqual(no("Keep the industry under 80 characters."));
  });

  it("a client and a person keep their names", () => {
    expect(checkProperty("client", "name", "  ")).toEqual(no("Enter the client's name."));
    expect(checkProperty("client", "name", "x".repeat(201))).toEqual(no("Keep the name under 200 characters."));
    expect(checkProperty("person", "first_name", "")).toEqual(no("Enter a first name."));
    expect(checkProperty("person", "last_name", "")).toEqual(ok(null));
  });

  it("checks emails and websites, and writes a website the way the firm's records do", () => {
    expect(checkProperty("client", "email", " office@acme.example ")).toEqual(ok("office@acme.example"));
    expect(checkProperty("client", "email", "office at acme")).toEqual(no("Enter an email address like name@example.com."));
    expect(checkProperty("client", "domain", "https://www.Acme.example/about")).toEqual(ok("www.acme.example"));
    expect(checkProperty("client", "domain", "not a site")).toEqual(no("Enter a website like example.com."));
  });

  it("takes only the choices a property has", () => {
    expect(checkProperty("client", "status", "former")).toEqual(ok("former"));
    expect(checkProperty("client", "status", "pending")).toEqual(no("Choose Lead, Client or Former."));
    expect(checkProperty("client", "status", null)).toEqual(no("Choose Lead, Client or Former."));
    expect(checkProperty("client", "ai_consent", false)).toEqual(ok(false));
    expect(checkProperty("client", "ai_consent", null)).toEqual(ok(null));
    expect(checkProperty("client", "ai_consent", "yes")).toEqual(no("Choose Allowed, Declined or Not on file."));
  });

  it("takes a member's id or no one, and a real calendar date", () => {
    const id = "00000000-0000-4000-8000-0000000000b2";
    expect(checkProperty("client", "responsible_id", id)).toEqual(ok(id));
    expect(checkProperty("client", "responsible_id", null)).toEqual(ok(null));
    expect(checkProperty("client", "originating_id", "Marcus")).toEqual(no("Choose someone in your firm."));
    expect(checkProperty("client", "client_since", "2021-03-15")).toEqual(ok("2021-03-15"));
    expect(checkProperty("client", "client_since", "")).toEqual(ok(null));
    expect(checkProperty("client", "client_since", "2021-02-30")).toEqual(no("Enter a date like 2021-03-15."));
  });

  it("keeps a person's roles once each, in one order", () => {
    expect(checkProperty("person", "client_roles", ["decision_maker", "primary_contact", "primary_contact"])).toEqual(
      ok(["primary_contact", "decision_maker"]),
    );
    expect(checkProperty("person", "client_roles", [])).toEqual(ok([]));
    expect(checkProperty("person", "client_roles", ["boss"])).toEqual(no("Choose from Primary contact, Billing contact and Decision maker."));
  });

  it("refuses anything that isn't an editable property of that kind of record", () => {
    expect(checkProperty("client", "workspace_id", "x")).toEqual(no("This property can't be edited."));
    expect(checkProperty("client", "first_name", "Acme")).toEqual(no("This property can't be edited."));
    expect(checkProperty("person", "status", "client")).toEqual(no("This property can't be edited."));
    expect(isEditable("client", "status")).toBe(true);
    expect(isEditable("person", "client_id")).toBe(false);
  });
});
