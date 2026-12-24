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

it("gives the office's phone and street, with what's missing left empty", () => {
  const lines = (c: Partial<Parameters<typeof vcard>[0]>) => vcard({ name: "Elena Park", ...c }, "https://x.example/lawyers/elena-park").split("\r\n");
  const whole = lines({ phone: "(718) 555-0118", street: "210 Willow Street, Suite 4", city: "Brooklyn", state: "NY" });
  expect(whole).toContain("TEL;TYPE=WORK,VOICE:(718) 555-0118");
  expect(whole).toContain("ADR;TYPE=WORK:;;210 Willow Street\\, Suite 4;Brooklyn;NY;;");
  expect(lines({ state: "NY" })).toContain("ADR;TYPE=WORK:;;;;NY;;");
  expect(lines({}).filter((l) => /^(TEL|ADR)/.test(l))).toEqual([]);
});
