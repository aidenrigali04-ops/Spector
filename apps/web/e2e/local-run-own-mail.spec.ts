import { expect, test } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * An invoice's email in one's own mail app (M5, slice 6f): what the Send dialog does where Spector can't send, as on a
 * site with no mail server. Local mode has one, so the invoice here names nobody, which comes to the same dialog. The
 * invoice is voided at the end.
 */

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
test.setTimeout(180_000);

test("the whole email is copied or opened in Dana's own mail, with a link that works", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/invoices");
  const create = page.getByRole("button", { name: "Create invoice" });
  await expectHydrated(create);
  await create.click();
  const start = page.getByRole("dialog", { name: "New invoice" });
  await start.getByRole("combobox", { name: "Matter" }).click();
  await page.getByRole("option", { name: `${BELLHAVEN} · ${CONTRACT.name}` }).click();
  await start.getByRole("button", { name: "Start draft" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
  const review = page.getByRole("button", { name: "Review invoice" });
  await expectHydrated(review);
  for (const remove of (await page.getByRole("button", { name: /^Remove recipient/ }).all()).reverse()) await remove.click();
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("menuitem", { name: "Expense" }).click();
  await page.getByRole("textbox", { name: "Line 1 description" }).fill("Own mail spec: courier");
  await page.getByRole("textbox", { name: "Line 1 amount each" }).fill("45");
  await expect(page.getByTestId("invoice-total")).toHaveText("$45.00");
  await review.click();
  await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);

  const send = page.getByRole("button", { name: "Send invoice" });
  await expectHydrated(send);
  await send.click();
  const dialog = page.getByRole("dialog", { name: "Send invoice" });
  await expect(dialog).toContainText("This invoice names nobody under Bill to, so add the address in your mail app.");
  // It isn't past due, so there's nothing to draft.
  await expect(dialog).not.toContainText("Draft with Spector");
  await dialog.getByRole("textbox", { name: "Add a note" }).fill("Thank you for your business.");
  await expectAccessible(page);
  await shot(page, "own-mail-1");
  await dialog.getByRole("button", { name: "Copy email" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Email copied. Paste it into your own mail, and attach the PDF.");
  const email = await page.evaluate(() => navigator.clipboard.readText());
  expect(email).toMatch(/^Hello,\n\nThank you for your business\.\n\n[\s\S]*Amount due: \$45\.00/);
  expect(email).not.toContain("attached");
  await dialog.getByRole("button", { name: "Open in your mail app" }).click();
  await expect(dialog.getByRole("status")).toHaveText("It's in your mail app. Attach the PDF and send it from there.");

  // The link in it is the invoice's own payment page.
  const pay = await context.newPage();
  await pay.goto(/https?:\S+\/pay\/[A-Za-z0-9_-]{43}/.exec(email)![0]);
  await expect(pay.getByText("Own mail spec: courier").first()).toBeVisible();
  await pay.close();

  await page.setViewportSize({ width: 375, height: 760 });
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  for (const name of ["Copy email", "Open in your mail app"]) await expect(dialog.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await shot(page, "own-mail-2-phone");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Void invoice" }).click();
  const gone = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await gone.getByRole("textbox").fill("Made by a test");
  await gone.getByRole("button", { name: "Void invoice" }).click();
  await expect(page.getByText("Made by a test").first()).toBeVisible();
});
