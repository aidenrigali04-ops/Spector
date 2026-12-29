import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, shot, type Person, type TestDocContent } from "./docs-support";

/*
 * Spector on a document's comments (Slice 8, Task 45): a reply drafted into the box and posted by the person, the change
 * a comment asks for put in as a suggestion, and what's still open, asked beside the page. The replies, the change and
 * the answer are recordings (packages/evals/fixtures/features/docs-comments.json, docs-change.json, docs-read.json); the
 * comments are a colleague's, made through the page's own route.
 */

const PREFIX = "Comment reply spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const PAYMENT = "Coastline shall pay Bellhaven $18,500 at the closing.";
const WIRE = "The payment is by wire to the account Bellhaven names.";
const CLOSING = "The closing takes place on February 12, 2031 at 10:00 a.m.";
const PARAS = [PAYMENT, WIRE, CLOSING];

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });
const thread = (page: Page, says: string) => page.getByRole("article", { name: "Comment by Sam Reyes" }).filter({ hasText: says });
const reply = (page: Page) => page.getByRole("textbox", { name: "Reply to Sam Reyes" });

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

/** A document of Dana's with Sam's comments on it, each on `quote`, open at the text. */
async function openCommented(page: Page, title: string, comments: { quote: string; body: string }[], as: (who: Person) => Promise<Page>) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: { type: "doc", content: PARAS.map(p) } });
  const sams = await as("sam");
  await sams.goto(`/docs/${id}`);
  for (const { quote, body: said } of comments) {
    const at = PARAS.findIndex((text) => text.includes(quote));
    // Where the paragraph's text starts: each one before it takes its letters and its two ends.
    const from = PARAS.slice(0, at).reduce((n, text) => n + text.length + 2, 1) + PARAS[at]!.indexOf(quote);
    const status = await sams.evaluate(
      async ([doc, anchor, text]) => (await fetch(`/api/docs/${doc}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "add", anchor, body: text }) })).status,
      [id, { quote, prefix: "", suffix: "", from, to: from + quote.length }, said] as const,
    );
    expect(status).toBe(200);
  }
  await sams.context().close();
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  // Drawn by the editor once the page runs, on a phone as on a computer.
  await expect(body(page).locator("[data-comment]")).toHaveCount(comments.length);
  return id;
}

test.describe("Spector on comments", () => {
  let as: (who: Person) => Promise<Page>;
  test.beforeEach(({ browser }) => {
    as = async (who) => (await browser.newContext({ storageState: AUTH_STATE[who] })).newPage();
  });

  test("a reply is drafted into the box, from what's typed too, and posted by the person", async ({ page }) => {
    const ASKED = "Which payment is this?";
    await openCommented(page, "reply", [{ quote: "The payment is by wire", body: ASKED }], as);
    await thread(page, ASKED).click();
    await page.getByRole("button", { name: "Draft a reply" }).click();
    await expect(reply(page)).toHaveValue(/^It's the \$18,500 Coastline pays/);
    await expect(reply(page)).toBeFocused();
    await expect(thread(page, ASKED)).toContainText("Drafted by Spector. Read it before you post it.");
    await expectAccessible(page);
    await shot(page, "docs-comments-ai-reply");

    // Where it rests, in the text.
    await page.getByRole("button", { name: /^Go to Coastline shall pay/ }).click();
    await expect(body(page)).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.getSelection()!.toString().trim())).toBe(PAYMENT);

    // Looked at, the draft is still there; left for the text, it waits in its thread.
    await expect(reply(page)).toHaveValue(/^It's the \$18,500 Coastline pays/);
    await body(page).getByText(CLOSING).click();
    await expect(reply(page)).toHaveCount(0);
    await expect(thread(page, ASKED)).toContainText("Your reply isn't posted yet");
    await thread(page, ASKED).click();
    await expect(reply(page)).toHaveValue(/^It's the \$18,500 Coastline pays/);

    // In the person's own words, which one press brings back.
    await reply(page).fill("the closing one, but lets say so");
    await page.getByRole("button", { name: "Draft a reply" }).click();
    await expect(reply(page)).toHaveValue("It's the payment at the closing. I'd like the text to say so.");
    await page.getByRole("button", { name: "Back to my words" }).click();
    await expect(reply(page)).toHaveValue("the closing one, but lets say so");
    await page.getByRole("button", { name: "Draft a reply" }).click();
    await expect(reply(page)).toHaveValue(/^It's the payment at the closing/);
    await reply(page).fill("It's the payment at the closing.");
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(reply(page)).toHaveValue("");
    await expect(thread(page, ASKED)).toContainText("It's the payment at the closing.");
    await expect(thread(page, ASKED)).toContainText("Dana Okafor");
  });

  test("a decision is left to the person, and nothing is written for them", async ({ page }) => {
    await openCommented(page, "decision", [{ quote: "$18,500", body: "Is $18,500 enough?" }], as);
    await thread(page, "enough").click();
    await page.getByRole("button", { name: "Draft a reply" }).click();
    await expect(thread(page, "enough")).toContainText("Whether the amount is enough is yours to decide.");
    await expect(reply(page)).toHaveValue("");
  });

  test("the change a comment asks for is read first and goes in as a suggestion; the thread stays open", async ({ page }) => {
    const id = await openCommented(page, "change", [{ quote: "February 12, 2031", body: "Make it February 26, the client is away." }], as);
    await thread(page, "February 26").click();
    await reply(page).fill("Agreed, doing it now.");
    await page.getByRole("button", { name: "Make this change" }).click();
    const card = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Suggest it" }) });
    await expect(card.locator("ins")).toHaveText([/^26,?$/]);
    await expect(card.locator("del")).toHaveText([/^12,?$/]);
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "docs-comments-ai-change");
    await card.getByRole("button", { name: "Suggest it" }).click();
    await expect(body(page).locator("ins")).toHaveText([/^26,?$/]);
    await expect.poll(async () => JSON.stringify(await documentContent(id))).toContain('"insertion"');
    await expect(thread(page, "February 26")).toBeVisible();
    await expect(body(page).locator("[data-comment]").first()).toBeVisible();
    await thread(page, "February 26").click();
    await expect(reply(page)).toHaveValue("Agreed, doing it now.");
  });

  test("what's still open is asked beside the page, and an answer opens the thread it rests on", async ({ page }) => {
    await openCommented(page, "open", [{ quote: "The payment is by wire", body: "Which payment is this?" }, { quote: "February 12, 2031", body: "Make it February 26, the client is away." }], as);
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await panel(page).getByRole("button", { name: "What's still open in the comments?" }).click();
    await expect(panel(page)).toContainText("Which payment the paragraph means hasn't been answered.");
    await expectAccessible(page);
    await shot(page, "docs-comments-ai-open");
    await panel(page).getByRole("button", { name: /^Sam Reyes's comment on “February 12, 2031”/ }).click();
    // With the panel beside the page there's no room for cards beside it, so the thread opens in the comment list.
    await expect(thread(page, "February 26")).toBeVisible();
    await expect(thread(page, "February 26")).toHaveAttribute("data-active", "true");
    // The list covers the text, which is out of reach by its role until it closes.
    await expect(page.locator("[data-doc-text] [data-comment=active]")).toHaveText("February 12, 2031");
    await expect(page).toHaveURL(/\/docs\/[\w-]+$/);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("a reply is drafted in the comment list, and a look at the text keeps it", async ({ page, browser }) => {
    await openCommented(page, "phone", [{ quote: "The payment is by wire", body: "Which payment is this?" }], async (who) => (await browser.newContext({ storageState: AUTH_STATE[who] })).newPage());
    const list = page.getByRole("dialog", { name: "Comments" });
    await page.getByRole("button", { name: /^Open comment history/ }).tap();
    await list.getByText("Which payment is this?").tap();
    await list.getByRole("button", { name: "Draft a reply" }).tap();
    await expect(reply(page)).toHaveValue(/^It's the \$18,500 Coastline pays/);
    // Its text isn't changed with Spector on a phone.
    await expect(list.getByRole("button", { name: "Make this change" })).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "docs-comments-ai-phone");
    await list.getByRole("button", { name: /^Go to Coastline shall pay/ }).tap();
    await expect(list).toHaveCount(0);
    await page.getByRole("button", { name: /^Open comment history/ }).tap();
    await list.getByText("Which payment is this?").tap();
    await expect(reply(page)).toHaveValue(/^It's the \$18,500 Coastline pays/);
  });
});
