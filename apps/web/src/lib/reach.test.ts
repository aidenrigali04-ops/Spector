import { expect, it } from "vitest";
import { mapHref, telHref } from "./reach";

it("calls the office, and leaves an extension to the person", () => {
  expect(telHref("(212) 555-0142 x3")).toBe("tel:2125550142");
  expect(telHref("+1 718.555.0118")).toBe("tel:+17185550118");
});

it("looks an address up by what's there of it", () => {
  const asked = (o: Parameters<typeof mapHref>[0]) => new URL(mapHref(o)).searchParams.get("query");
  expect(asked({ street: "210 Willow Street, Suite 4", city: "Brooklyn", state: "NY" })).toBe("210 Willow Street, Suite 4, Brooklyn, NY");
  expect(asked({ street: null, city: "Brooklyn", state: "NY" })).toBe("Brooklyn, NY");
});
