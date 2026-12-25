import { describe, expect, it } from "vitest";
import { TRY, tryHref } from "./paths";

describe("the sample's own copy of each address", () => {
  it("opens a record on its page under /try", () => {
    expect(tryHref("/clients/bellhaven")).toBe(`${TRY}/clients/bellhaven`);
    expect(tryHref("/matters/coastline")).toBe(`${TRY}/matters/coastline`);
    expect(tryHref("/docs/supply")).toBe(`${TRY}/docs/supply`);
    expect(tryHref("/chats/chat-1")).toBe(`${TRY}/chats/chat-1`);
    expect(tryHref("/calendar")).toBe(`${TRY}/calendar`);
  });

  it("opens a contact at their client, and someone across the table at the matter", () => {
    expect(tryHref("/clients/people/bellhaven-contact")).toBe(`${TRY}/clients/bellhaven`);
    expect(tryHref("/clients/people/coastline-side-1")).toBe(`${TRY}/matters/coastline`);
    expect(tryHref("/clients/people/someone")).toBe(`${TRY}/clients`);
  });

  it("takes a new event or invoice there with what the sentence said", () => {
    expect(tryHref("/calendar/event/new?start=2027-01-05T14%3A00%3A00.000Z&title=Call")).toBe(`${TRY}/calendar?new=1&start=2027-01-05T14%3A00%3A00.000Z&title=Call`);
    expect(tryHref("/invoices/new?matter=coastline")).toBe(`${TRY}/invoices?new=1&matter=coastline`);
    expect(tryHref("/invoices/new")).toBe(`${TRY}/invoices?new=1`);
  });

  it("leaves the public site's addresses, and other sites', as they are", () => {
    for (const href of ["/citation-checker", "/sign-up", "/clientsandmore", "https://www.law.cornell.edu/rules/frcp/rule_12"]) expect(tryHref(href)).toBe(href);
  });
});
