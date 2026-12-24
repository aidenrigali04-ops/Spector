import { describe, expect, it } from "vitest";
import type { CardText } from "./card";
import { signatureHtml, signatureWords } from "./signature";

const TEXT: CardText = { name: "Elena Park", title: "Partner", firm: "Park & Daughters", phone: "(718) 555-0142", email: "elena@example.com", place: "Brooklyn, New York", beside: "" };
const PARTS = { page: "https://spector.example/lawyers/elena-park?from=signature", photo: null, ask: "Ask me for a consultation", color: "#14532d" };

describe("an email signature", () => {
  it("has the page's link, the person's lines and no photo unless there is one", () => {
    const html = signatureHtml(TEXT, PARTS);
    expect(html).toContain('<a href="https://spector.example/lawyers/elena-park?from=signature" style="color:#14532d;text-decoration:none">Ask me for a consultation</a>');
    expect(html).toContain("Partner, Park &amp; Daughters");
    expect(html).not.toContain("<img");
    expect(signatureHtml(TEXT, { ...PARTS, photo: "https://spector.example/p" })).toContain('<img src="https://spector.example/p" width="64" height="64" alt=""');
  });

  it("can't be broken out of by what someone types", () => {
    const html = signatureHtml({ ...TEXT, name: '<img src=x onerror="alert(1)">', firm: "</table><script>" }, PARTS);
    expect(html).not.toMatch(/<script|<img|onerror="/);
    expect(html.match(/<\/table>/g)).toHaveLength(1);
  });

  it("leaves out what's empty, in the words too", () => {
    const bare = { ...TEXT, title: "", firm: " ", phone: "", place: "" };
    expect(signatureHtml(bare, PARTS)).not.toContain("#475467");
    expect(signatureWords(bare, PARTS)).toBe("Elena Park\nAsk me for a consultation: https://spector.example/lawyers/elena-park?from=signature");
    expect(signatureWords(TEXT, PARTS).split("\n")).toEqual(["Elena Park", "Partner, Park & Daughters", "(718) 555-0142", "Brooklyn, New York", expect.stringContaining("from=signature")]);
  });
});
