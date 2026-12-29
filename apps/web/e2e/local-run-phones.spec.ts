import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Billing on a phone (M5, slice 7), as local mode's seeded firm uses it, at 390 pixels and at 320, the narrowest a page
 * has to work at. Nothing scrolls sideways but the strips meant to; a row opens from anywhere on it; an invoice's lines
 * say on one line what their columns do on a wide screen; and a client pays right under the amount. It changes nothing.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()!.width}.png` });
};
const WIDTHS = [390, 320] as const;

/** What sticks out of the page, or of a table: the billing tabs and the payment filters scroll in their own strips. */
const sticksOut = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push("the page");
    for (const t of document.querySelectorAll<HTMLElement>("main table")) if (t.parentElement!.scrollWidth > t.parentElement!.clientWidth + 1) out.push(`table ${t.getAttribute("aria-label")}`);
    const strip = (e: Element | null): boolean => e !== null && (/auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth && !e.querySelector("table") ? true : strip(e.parentElement));
    for (const e of document.querySelectorAll<HTMLElement>("main a, main button, main input, [role=dialog] button, [role=dialog] input")) {
      const box = e.getBoundingClientRect();
      if (box.width > 0 && box.right > innerWidth + 1 && !strip(e)) out.push(`${e.tagName} ${e.getAttribute("aria-label") ?? e.textContent}`);
    }
    return out;
  });
const fitsAt = async (page: Page, name: string) => {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await shot(page, `phone-${name}`);
    await expect.configure({ soft: true }).poll(() => sticksOut(page), { message: `${name} at ${width}`, timeout: 4_000 }).toEqual([]);
    await expectAccessible(page);
  }
};

test.setTimeout(180_000);

test.describe("Dana, on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("the lists fit, and a row opens from anywhere on it", async ({ page }) => {
    await page.goto("/invoices/payments");
    await expect(page.getByRole("table", { name: "Payments" })).toBeVisible();
    await fitsAt(page, "payments");
    await page.goto("/invoices/time");
    await expectHydrated(page.getByRole("button", { name: "New entry" }).first());
    await fitsAt(page, "time");
    await page.goto("/invoices/retainers");
    await expectHydrated(page.getByRole("button", { name: "Request retainer" }).first());
    await fitsAt(page, "retainers");

    await page.goto("/invoices");
    const table = page.getByRole("table", { name: "Invoices" });
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    await fitsAt(page, "invoices");
    await page.setViewportSize({ width: 390, height: 844 });
    const row = table.getByRole("row").filter({ hasText: "ML-2026-" }).first();
    await expect(row).toContainText(/· due /);
    // On the amount, which is no link on a wide screen: here the row's own link lies over it.
    await row.scrollIntoViewIfNeeded();
    const cell = (await row.getByRole("cell").first().boundingBox())!;
    await page.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2);
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  });

  test("an invoice says each line's day, person, hours and rate under its words", async ({ page }) => {
    await page.goto("/invoices?tab=outstanding");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    await page.getByRole("table", { name: "Invoices" }).getByRole("link", { name: /^ML-/ }).first().click();
    const services = page.getByRole("table", { name: "Professional services" });
    await expect(services.getByText(/^[A-Z][a-z]{2} \d+, \d{4} · .+ · [\d.]+ h at \$/).first()).toBeVisible();
    await expect(services.getByRole("columnheader", { name: "Rate" })).toBeHidden();
    await fitsAt(page, "invoice");

    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Issue credit note" }).click();
    await expect(page.getByRole("dialog", { name: "Issue credit note" }).getByRole("radio", { name: "Other" })).toBeVisible();
    await fitsAt(page, "credit-note");
  });

  test("a draft can be reviewed and finalized", async ({ page }) => {
    await page.goto("/invoices?tab=draft");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    await page.getByRole("table", { name: "Invoices" }).getByRole("link", { name: "Draft" }).first().click();
    await page.getByRole("link", { name: "Edit invoice" }).click();
    const review = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(review);
    await fitsAt(page, "editor");
    await review.click();
    const sheet = page.getByRole("dialog", { name: "Review invoice" });
    await expect(sheet.getByRole("button", { name: /^Finalize|^Request approval/ }).first()).toBeVisible();
    await fitsAt(page, "review");
  });

  test("a client pays right under the amount", async ({ page }) => {
    await page.goto("/invoices?tab=outstanding");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    await page.getByRole("table", { name: "Invoices" }).getByRole("link", { name: /^ML-/ }).first().click();
    const open = page.getByRole("button", { name: "Open payment page" });
    await expectHydrated(open);
    const popup = page.waitForEvent("popup");
    await open.click();
    const pay = await popup;
    await expectHydrated(pay.getByRole("button", { name: /^Pay \$/ }));
    await pay.setViewportSize({ width: 390, height: 844 });
    const top = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!.y;
    const [amount, card, details] = [await top(pay.getByTestId("pay-amount")), await top(pay.getByLabel("Card number")), await top(pay.getByRole("heading", { name: "Invoice details" }))];
    expect(amount).toBeLessThan(card);
    expect(card).toBeLessThan(details);
    await fitsAt(pay, "pay");
    // On a wide screen the two are side by side again.
    await pay.setViewportSize({ width: 1280, height: 900 });
    expect(await top(pay.getByRole("heading", { name: /^Pay \$/ }))).toBeLessThan(await top(pay.getByRole("heading", { name: "Invoice details" })));
    expect((await pay.getByLabel("Card number").boundingBox())!.x).toBeGreaterThan((await pay.getByRole("heading", { name: "Invoice details" }).boundingBox())!.x + 300);
    await shot(pay, "phone-pay-wide");
  });
});
