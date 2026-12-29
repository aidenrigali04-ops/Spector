import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * AI from the typed notes (M7), on local mode's seeded firm. Dana types what was said on a call filed to the Bellhaven
 * dispute, and something of their own in the private note. Spector sums the shared notes up, each point going to its
 * line, and Dana adds that to their notes, once. A question answered from the firm's records is kept in the private note.
 * What's left to be done is found, and one of it made a task, once. The recap for the client is drafted for Dana to
 * change, with an attorney asked to read it and the firm's own line kept out. On a phone, it's under the notes. The
 * answers are recordings (packages/evals/fixtures/features/meetings-*.json), so this is the page and its links, not what
 * a model would say. What Spector is given, and who may ask, is proven in src/server/meetings/spector-routes.test.ts.
 */

const CUTOFF = "Judge set the discovery cutoff for March 12.";
const SERVE = "Sam to serve the amended disclosures by January 15.";
const OURS = "Internal: our delay claim is thin without the receipts.";
const LINES = [CUTOFF, "Marcus will send us the signed delivery receipts by Friday.", SERVE, "Coastline wants a mediator. We haven't answered.", OURS];
const PRIVATE = "They would settle for less.";

const panelOf = (page: Page) => page.getByRole("complementary", { name: "File and share" }).filter({ visible: true });
const spector = (page: Page) => panelOf(page).getByRole("region", { name: "Spector", exact: true });
const notes = (page: Page) => page.getByRole("textbox", { name: "Notes", exact: true }).filter({ visible: true });
const saved = (page: Page, name: RegExp) => expect(page.getByRole("region", { name }).filter({ visible: true }).getByRole("status").first()).toHaveText("Saved", { timeout: 10_000 });

/** A call that's going on now, filed to the dispute, with its notes typed. */
async function called(page: Page): Promise<void> {
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const panel = panelOf(page);
  await panel.getByRole("button", { name: "File it" }).click();
  await panel.getByRole("combobox", { name: "Matter" }).fill("Bellhaven contract");
  await panel.getByRole("option", { name: new RegExp(CONTRACT.name) }).click();
  await panel.getByRole("button", { name: "File", exact: true }).click();
  await expect(panel.getByRole("link", { name: CONTRACT.name })).toBeVisible();
  await notes(page).click();
  for (const [i, line] of LINES.entries()) {
    if (i) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("a call's notes give one summary with its lines linked, one task and a recap to change", async ({ page }) => {
  await called(page);
  await page.getByRole("textbox", { name: "Private notes" }).fill(PRIVATE);

  // Straight away: what's typed is saved first, and then read.
  await spector(page).getByRole("button", { name: "Summarize" }).click();
  const answer = spector(page).getByRole("region", { name: /^Spector/ });
  await expect(answer).toContainText("Decided");
  await expect(answer).toContainText("The judge set the discovery cutoff for March 12.");
  await expect(answer).toContainText("Still open");
  await expect(answer).not.toContainText(PRIVATE);
  await expectAccessible(page);
  await shot(page, "meetings-spector-summary");
  await answer.getByRole("button", { name: /^Go to the line in Your notes: “Sam to serve/ }).click();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(SERVE);

  // Into the note, and once.
  await answer.getByRole("button", { name: "Add to my notes" }).click();
  await expect(answer).toContainText("Added to your notes.");
  await expect(notes(page).getByRole("heading", { name: "Summary by Spector" })).toHaveCount(1);
  await saved(page, /^Notes$/);
  await spector(page).getByRole("button", { name: "Summarize" }).click();
  await answer.getByRole("button", { name: "Add to my notes" }).click();
  await expect(answer).toContainText("It's already in your notes.");
  await expect(notes(page).getByRole("heading", { name: "Summary by Spector" })).toHaveCount(1);

  // A question the notes don't answer, from the engagement letter: not everyone here may open it.
  await spector(page).getByRole("textbox", { name: "Ask about this meeting" }).fill("What is our hourly rate for this client?");
  await page.keyboard.press("Enter");
  await expect(answer).toContainText("$450 per hour");
  await expect(answer.getByRole("link").first()).toBeVisible();
  await answer.getByRole("button", { name: "Add to my private notes" }).click();
  await expect(answer).toContainText("Added to your private notes.");
  await expect(page.getByRole("textbox", { name: "Private notes" })).toContainText("$450 per hour");
  await expect(notes(page)).not.toContainText("$450 per hour");

  // What's left to be done, and one of it a task.
  await spector(page).getByRole("button", { name: "Find tasks" }).click();
  const item = answer.getByRole("listitem").filter({ hasText: "Serve the amended disclosures" });
  await expect(item).toContainText(/“by January 15”, \w{3}, Jan 15/);
  await expect(answer.getByRole("listitem").filter({ hasText: "Send the signed delivery receipts" })).toContainText("Client's promise");
  await item.getByRole("button", { name: /^Make task/ }).click();
  const dialog = page.getByRole("dialog", { name: "Make a task" });
  await expect(dialog.locator("blockquote")).toHaveText(SERVE);
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Serve the amended disclosures");
  await expect(dialog.getByRole("combobox", { name: "Owner" })).toContainText("Sam");
  await expect(dialog.getByLabel("Due")).toHaveValue(/-01-15$/);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Make task" }).click();
  await expect(dialog).toBeHidden();
  await expect(item).toContainText("Already a task, Sam");
  await expect(page.getByRole("region", { name: "Action items" }).getByText("Serve the amended disclosures", { exact: true })).toHaveCount(1);
  await spector(page).getByRole("button", { name: "Find tasks" }).click();
  await expect(item).toContainText("Already a task, Sam");
  await expect(item.getByRole("button", { name: /^Make task/ })).toHaveCount(0);

  // The recap: a draft to change, an attorney asked for, and the firm's own line kept out. Nothing is sent.
  await panelOf(page).getByRole("button", { name: `Share with ${BELLHAVEN}` }).click();
  const share = page.getByRole("dialog", { name: `Share with ${BELLHAVEN}` });
  await share.getByRole("button", { name: "Draft with Spector" }).click();
  const recap = share.getByRole("textbox", { name: /^Recap/ });
  await expect(recap).toHaveValue(/^The judge set March 12 as the last day for discovery\.\n\nPlease send us/);
  await expect(recap).not.toHaveValue(/delay claim/);
  await expect(share.getByRole("checkbox", { name: /^Have an attorney read it first/ })).toBeChecked();
  await share.getByText("One line was kept out as the firm's own").click();
  await expect(share.getByRole("listitem").filter({ hasText: OURS }).first()).toBeVisible();
  await expect(share.getByRole("button", { name: "Share", exact: true })).toBeEnabled();
  await expectAccessible(page);
  await shot(page, "meetings-spector-recap");
  await recap.fill("Thank you for your time today.");
  await share.getByRole("button", { name: "Cancel" }).click();
  await expect(share).toBeHidden();
  await expect(panelOf(page).getByRole("region", { name: "In the client portal" })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the notes are asked about from under them, and what they don't say is said", async ({ page }) => {
    await called(page);
    const ask = async (question: string) => {
      await spector(page).getByRole("textbox", { name: "Ask about this meeting" }).fill(question);
      await spector(page).getByRole("button", { name: "Ask", exact: true }).click();
    };
    const answer = spector(page).getByRole("region", { name: /^Spector/ });
    await ask("When is the cutoff?");
    await expect(answer).toContainText("The discovery cutoff is March 12.");
    await expectAccessible(page);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await shot(page, "meetings-spector-phone");
    await answer.getByRole("button", { name: /^Go to the line in Your notes/ }).click();
    await expect(notes(page).getByText(CUTOFF)).toBeInViewport();
    await ask("What did the judge say about sanctions?");
    await expect(answer).toContainText("don't say.");
  });
});
