import { AD_RULES_READ } from "@spector/core";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARTICLES } from "./articles";
import { GROUPS, helpAt, inGroup, picturesOf, plainly, said } from "./cards";
import { findHelp } from "./find";
import { ASKED_FIRST } from "./help-page";
import { TROUBLE } from "./trouble";
import type { HelpGroup } from "./types";

const PUBLIC = join(__dirname, "../../../../public");
const everyWord = ARTICLES.flatMap((a) => [a.ask, a.short, ...a.steps.map((s) => s.say), a.done.say, ...a.notes.flatMap((n) => [n.title, n.body])]).concat(TROUBLE.flatMap((t) => [t.q, t.a]));

describe("the help center's articles", () => {
  it("each has its own address and question, and a place in the list", () => {
    expect(new Set(ARTICLES.map((a) => a.slug)).size).toBe(ARTICLES.length);
    expect(new Set(ARTICLES.map((a) => a.ask)).size).toBe(ARTICLES.length);
    expect((Object.keys(GROUPS) as HelpGroup[]).flatMap(inGroup)).toHaveLength(ARTICLES.length);
    for (const g of Object.keys(GROUPS) as HelpGroup[]) expect(inGroup(g).length, g).toBeGreaterThan(2);
    for (const a of ARTICLES) expect(a.slug, a.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it("leads only to answers there are", () => {
    for (const slug of ASKED_FIRST) expect(helpAt(slug), slug).toBeDefined();
    for (const a of ARTICLES) {
      expect(a.next.length, a.slug).toBeGreaterThan(0);
      expect(a.next, a.slug).not.toContain(a.slug);
      for (const slug of a.next) expect(helpAt(slug), `${a.slug} leads to ${slug}`).toBeDefined();
    }
  });

  it("has a picture of the product for every step, and keeps none it doesn't use", () => {
    const used = new Set<string>();
    for (const a of ARTICLES) {
      const { shots, taken } = picturesOf(a.slug);
      expect(shots, `${a.slug}: take its pictures with pnpm help:pictures`).toHaveLength(a.steps.length + 1);
      expect(taken, a.slug).toMatch(/^\d{4}-\d\d-\d\d$/);
      for (const { src, box } of shots) {
        used.add(src);
        const [x, y, w, h] = box;
        // The place to look is on the picture, all of it.
        expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1280 && y < 800, `${a.slug}: ${box.join()}`).toBe(true);
      }
    }
    for (const src of used) expect(existsSync(join(PUBLIC, src)), src).toBe(true);
    expect(readdirSync(join(PUBLIC, "site/help")).filter((f) => !used.has(`/site/help/${f}`))).toEqual([]);
  });

  it("says it plainly", () => {
    for (const a of ARTICLES) {
      // A search result shows about this much.
      expect(a.short.length, `${a.slug}: ${a.short.length} letters`).toBeLessThan(190);
      expect(a.ask, a.slug).toMatch(/^[a-z].*[^.?!]$/);
      expect(a.notes.length, a.slug).toBeGreaterThan(0);
      for (const { say } of [...a.steps, a.done]) {
        expect(say.split("**").length % 2, say).toBe(1);
        // The product's own apostrophes are straight: a word in bold is on the screen exactly as written.
        for (const [words, onScreen] of said(say)) if (onScreen) expect(words, say).not.toMatch(/[’“”]/);
        expect(plainly(say), say).toMatch(/[.?!]$/);
      }
    }
    for (const words of everyWord) {
      expect(words).not.toMatch(/[→·]|coming soon|simply|just press|please/i);
      expect(words, "curly quotes").not.toMatch(/['"]/);
    }
  });
});

describe("what the advertising article says about the rules", () => {
  it("gives the day they were last read", () => {
    const day = new Date(`${AD_RULES_READ}T12:00:00Z`).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
    expect(JSON.stringify(helpAt("follow-the-advertising-rules")!.notes)).toContain(day);
  });
});

describe("finding an answer", () => {
  const first = (typed: string) => findHelp(ARTICLES, typed)[0]?.slug;

  it.each([
    ["add a client", "add-a-client"],
    ["how do I add a client?", "add-a-client"],
    ["track changes", "suggest-a-change"],
    ["cite check", "check-citations"],
    ["fake cases", "check-citations"],
    ["I deleted a client by mistake", "get-back-something-i-deleted"],
    ["vacation", "have-someone-cover-for-me"],
    ["import excel", "import-my-clients"],
    ["get paid by check", "record-a-check"],
    ["hourly rate", "set-our-rates"],
    ["start a timer", "time-my-work-as-i-go"],
    ["statute of limitations reminder", "add-a-deadline"],
    ["ethical wall", "keep-a-matter-private"],
    ["download as word", "get-a-word-or-pdf-copy"],
    ["e-signature", "get-an-agreement-signed"],
    ["my matter won't open", "open-a-matter"],
    ["bar number", "publish-my-profile"],
    ["hire an intern", "invite-a-student-to-interview"],
    ["attorney advertising", "follow-the-advertising-rules"],
    ["can I say specialist", "follow-the-advertising-rules"],
  ])("“%s” finds %s", (typed, slug) => expect(first(typed)).toBe(slug));

  it("forgives a slip of the finger", () => {
    expect(first("invocie")).toMatch(/invoice/);
    expect(first("templete")).toMatch(/template/);
    expect(first("notificatons")).toBe("choose-my-notifications");
  });

  it("finds nothing for nothing, and for words nobody uses here", () => {
    expect(findHelp(ARTICLES, "  ")).toEqual([]);
    expect(findHelp(ARTICLES, "xylophone qwerty")).toEqual([]);
  });
});
