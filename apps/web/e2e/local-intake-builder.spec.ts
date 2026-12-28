import { expect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The form builder (Phase 3), on local mode's seeded firm. Dana builds a form from nothing: drags questions in, writes them,
 * makes one a follow-up, moves one, and publishes. It's there after a reload, and it's what a client gets.
 */

test.describe.configure({ mode: "serial" });

const NAME = "Roof claims";
const dana = (browser: Browser) => browser.newContext({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });

/** Drags from one place to another as a hand does: down, a little, there, up. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await expect(page.locator("[data-landing], ol[aria-label=Questions] .border-cta")).toHaveCount(1);
  await page.mouse.up();
}
const middle = async (page: Page, selector: ReturnType<Page["locator"]>) => {
  const b = (await selector.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test("Dana builds a form from nothing and publishes it", async ({ browser }) => {
  const context = await dana(browser);
  const page = await context.newPage();
  await page.goto("/settings/brand");
  const review = page.getByRole("button", { name: "Review and publish" });
  await expectHydrated(review);
  const card = page.getByRole("region", { name: "Intake form" });
  if (!(await card.isVisible())) {
    await review.click();
    await page.getByRole("button", { name: "Publish brand" }).click();
  }
  await expect(card).toBeVisible();

  await page.goto("/clients/forms/new");
  const blank = page.getByRole("button", { name: "Start with a blank form" });
  await expectHydrated(blank);
  await blank.click();
  const name = page.getByRole("textbox", { name: "Form name" });
  await expect(name).toHaveValue(/^New form/);
  await expectHydrated(name);
  await name.fill(NAME);
  const list = page.getByRole("list", { name: "Questions" });
  const kinds = page.getByRole("complementary", { name: "Add a question" });
  await expectAccessible(page);

  await drag(page, await middle(page, kinds.getByRole("button", { name: "Yes or no" })), await middle(page, list));
  await page.getByLabel("Question", { exact: true }).fill("Did a storm do it?");
  await kinds.getByRole("button", { name: "Date" }).click();
  await page.getByLabel("Question", { exact: true }).fill("When was the storm?");
  await page.getByRole("button", { name: "Ask only if…" }).click();
  await expect(page.getByRole("combobox", { name: "Which question" })).toContainText("Did a storm do it?");
  await expectAccessible(page);

  // A choice, dropped above both, then moved to the end by its grip.
  const first = (await list.locator("[data-question]").first().boundingBox())!;
  await drag(page, await middle(page, kinds.getByRole("button", { name: "Choose one" })), { x: first.x + first.width / 2, y: first.y + 6 });
  await page.getByLabel("Question", { exact: true }).fill("What kind of roof is it?");
  await page.getByLabel("Answer 1", { exact: true }).fill("Shingle");
  await page.getByLabel("Answer 1", { exact: true }).press("Enter");
  await page.getByLabel("Answer 2", { exact: true }).fill("Tile");
  await page.getByLabel("Answer 2", { exact: true }).press("Enter");
  await page.getByLabel("Answer 3", { exact: true }).fill("Metal");
  await page.getByLabel("Answer 3", { exact: true }).press("Escape");
  await expect(list.getByRole("button", { name: "Change “What kind of roof is it?”" })).toBeFocused();
  const last = (await list.locator("[data-question]").last().boundingBox())!;
  await drag(page, await middle(page, list.getByTitle("Drag to move").first()), { x: last.x + last.width / 2, y: last.y + last.height - 4 });
  await expect(list.locator("[data-question]").last()).toContainText("What kind of roof is it?");
  await expect(page.getByText("Saved. Only your firm sees it.")).toBeVisible();
  await expectAccessible(page);

  await page.reload();
  await expect(name).toHaveValue(NAME);
  await expect(list.locator("[data-question]")).toHaveCount(3);
  await expect(list.locator("[data-question]").nth(1)).toContainText("Only if they answer “Yes”");
  const preview = page.getByRole("button", { name: "Preview" });
  await expectHydrated(preview);
  await preview.click();
  const dialog = page.getByRole("dialog", { name: "Try your form" });
  await expect(dialog.getByText("When was the storm?")).toHaveCount(0);
  await dialog.getByText("Yes", { exact: true }).click();
  await expect(dialog.getByText("When was the storm?")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Form published")).toBeVisible();
  await context.close();
});

test("on a phone Dana adds and changes a question in a sheet, and people get it once it's published", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/clients/forms");
  await page.getByRole("link", { name: NAME }).click();
  const add = page.getByRole("button", { name: "Add a question" });
  await expectHydrated(add);
  await add.click();
  await page.getByRole("dialog", { name: "Add a question" }).getByRole("button", { name: "Short answer" }).click();
  const sheet = page.getByRole("dialog", { name: "Short answer" });
  await sheet.getByLabel("Question", { exact: true }).fill("Who insures the building?");
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Saved. People still get the version you published.")).toBeVisible();
  const outside = await browser.newContext();
  const theirs = await outside.newPage();
  const look = async () => {
    await theirs.goto(new URL("/clients/forms", page.url()).origin + (await address(page)));
    await theirs.getByText(NAME, { exact: true }).click();
    const next = theirs.getByRole("button", { name: "Continue" });
    await expectHydrated(next);
    await next.click();
    await expect(theirs.getByText("Did a storm do it?")).toBeVisible();
  };
  await look();
  await expect(theirs.getByText("Who insures the building?")).toHaveCount(0);
  await page.getByRole("button", { name: "Publish changes" }).click();
  await expect(page.getByText("Changes published")).toBeVisible();
  await look();
  await expect(theirs.getByText("Who insures the building?")).toBeVisible();
  await outside.close();
  await context.close();
});

/** The same as `drag`, with a finger: the browser's own touch events. */
async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  await touch("touchStart", from);
  for (let i = 1; i <= 8; i++) await touch("touchMove", { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
  await expect(page.locator("[data-landing], ol[aria-label=Questions] .border-cta")).toHaveCount(1);
  await touch("touchEnd");
  await cdp.detach();
}

test("with a finger Dana moves a question on a phone, and drags one in on a tablet", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/clients/forms");
  await page.getByRole("link", { name: NAME }).click();
  await expectHydrated(page.getByRole("button", { name: "Add a question" }));
  const questions = page.getByRole("list", { name: "Questions" }).locator("[data-question]");
  await expect(questions).toHaveCount(4);
  await expect(questions.last()).toContainText("Who insures the building?");
  const grip = questions.last().getByTitle("Drag to move");
  await grip.scrollIntoViewIfNeeded();
  const above = (await questions.nth(2).boundingBox())!;
  await swipe(page, await middle(page, grip), { x: above.x + above.width / 2, y: above.y + 6 });
  await expect(questions.nth(2)).toContainText("Who insures the building?");
  await expect(page.getByText("Saved. People still get the version you published.")).toBeVisible();

  await page.setViewportSize({ width: 1180, height: 820 });
  const kind = page.getByRole("complementary", { name: "Add a question" }).getByRole("button", { name: "Date" });
  await expect(kind).toBeVisible();
  const first = (await questions.first().boundingBox())!;
  await swipe(page, await middle(page, kind), { x: first.x + first.width / 2, y: first.y + 6 });
  await expect(questions).toHaveCount(5);
  await page.getByLabel("Question", { exact: true }).fill("When was the roof put on?");
  await expect(questions.first().getByLabel("Question", { exact: true })).toHaveValue("When was the roof put on?");
  await expect(page.getByText("Saved. People still get the version you published.")).toBeVisible();
  await page.reload();
  await expect(questions.first()).toContainText("When was the roof put on?");
  await expect(questions.nth(3)).toContainText("Who insures the building?");
  await context.close();
});

/** The firm's one link, as its Forms page has it. */
async function address(page: Page): Promise<string> {
  const other = await page.context().newPage();
  await other.goto("/clients/forms");
  const shown = await other.locator("code").textContent();
  await other.close();
  return `/intake/${shown!.split("/intake/")[1]!.trim()}`;
}

// Whatever happened above, the firm's link asks what it did before: other tests fill it in.
test.afterAll(async ({ browser }) => {
  const context = await dana(browser);
  const page = await context.newPage();
  await page.goto("/clients/forms");
  await expect(page.getByRole("heading", { level: 1, name: "Forms" })).toBeVisible();
  for (const name of [NAME, "New form"]) {
    const more = page.getByRole("button", { name: `More for ${name}` });
    if (!(await more.isVisible())) continue;
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete form" }).click();
    await expect(more).toHaveCount(0);
  }
  await context.close();
});
