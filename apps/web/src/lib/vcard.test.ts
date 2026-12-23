import { expect, it } from "vitest";
import { vcard } from "./vcard";

it("writes a contact, and nothing typed can add a line", () => {
  const card = vcard({ name: "Elena Marie Park", firm: "Park, Lee; Co", title: "Attorney\r\nEMAIL:evil@x.example", city: "Brooklyn", state: "NY" }, "https://x.example/lawyers/elena-park");
  const lines = card.split("\r\n");
  expect(lines).toContain("N:Park;Elena Marie;;;");
  expect(lines).toContain("ORG:Park\\, Lee\\; Co");
  expect(lines.filter((l) => l.startsWith("EMAIL"))).toEqual([]);
  expect(lines.at(-2)).toBe("END:VCARD");
});
