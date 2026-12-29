import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, expectAccessible, expectHydrated, RIDGEWAY } from "./docs-support";

/*
 * The firm's own letterhead on what billing sends (M5, slice 7), as local mode's seeded firm uses it: Dana publishes a
 * logo, a color and contact lines in Settings, Brand, and a bill's email, PDF and payment page carry them. Named to run
 * after the other billing specs, whose emails have no logo in them. What a draft brand, an SVG or a damaged logo does
 * is proven in src/server/billing/letterhead.test.ts.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PORT = process.env.SPECTOR_E2E_PORT ?? "3100";
const MAIL = join(process.env.SPECTOR_E2E_DATA_DIR ?? join(process.cwd(), ".spector-data", `e2e-${PORT}`), "sent-email");
const CLIENT = "letterhead@ridgeway-holdings.example";
const GREEN = "#0f766e";

interface Mail {
  to: { address: string }[];
  from: { name: string };
  replyTo: string | null;
  text: string;
  html: string;
  attachments: { filename: string; bytes: number; cid?: string }[];
}
const mailToClient = (): Mail | undefined =>
  readdirSync(MAIL)
    .filter((n) => n.endsWith(".json"))
    .map((n) => JSON.parse(readFileSync(join(MAIL, n), "utf8")) as Mail)
    .find((m) => m.to.some((t) => t.address === CLIENT));
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

let payUrl = "";
let logo: Buffer;

test.describe("Dana's firm bills under its own name", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("the logo, color and contact lines are published in Settings, Brand", async ({ page, browser }) => {
    const blank = await browser.newPage({ deviceScaleFactor: 2 });
    await blank.setContent(
      `<div id="logo" style="display:inline-block;padding:4px 0;font:600 26px Georgia;color:${GREEN}">Marrow <span style="font-style:italic">&amp;</span> Lisle</div>`,
    );
    logo = await blank.locator("#logo").screenshot({ omitBackground: true });
    await blank.close();

    await page.goto("/settings/brand");
    const review = page.getByRole("button", { name: "Review and publish" });
    await expectHydrated(review);
    await page.locator('input[type="file"][data-logo="light"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logo });
    await page.getByRole("textbox", { name: "Brand color", exact: true }).fill(GREEN);
    await page.getByRole("textbox", { name: "Contact details" }).fill("400 Elm Street, Suite 2\nSpringfield, IL 62701\n(217) 555-0142");
    await page.getByRole("textbox", { name: "Reply-to address" }).fill("billing@marrow-lisle.example");
    await page.getByRole("textbox", { name: "Reply-to address" }).blur();
    await expect(review).toBeEnabled();
    await review.click();
    await page.getByRole("button", { name: "Publish brand" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await shot(page, "letterhead-0-brand");
  });

  test("the bill's email and PDF carry them", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: `${RIDGEWAY} · ${ACQUISITION.name}` }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    if ((await page.getByRole("textbox", { name: "Recipient 1 email" }).count()) === 0) await page.getByRole("button", { name: "Add recipient" }).click();
    await page.getByRole("textbox", { name: "Recipient 1 name" }).fill("Ridgeway accounts");
    await page.getByRole("textbox", { name: "Recipient 1 email" }).fill(CLIENT);
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Time" }).click();
    await page.getByRole("textbox", { name: "Line 1 description" }).fill("Letterhead spec: closing checklist");
    await page.getByRole("textbox", { name: "Line 1 hours" }).fill("2");
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("400");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    // The preview draws the logo too.
    const preview = page.locator("iframe[src^='blob:']");
    await expect
      .poll(() => preview.evaluate(async (f: HTMLIFrameElement) => (await (await fetch(f.src)).text()).includes("/Subtype /Image")), { timeout: 30_000 })
      .toBe(true);
    await shot(page, "letterhead-1-editor");
    await page.getByRole("button", { name: "Review invoice" }).click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize and send…" }).click();
    const send = page.getByRole("dialog", { name: "Send invoice" });
    await expect(send.getByTestId("email-preview")).toContainText("400 Elm Street, Suite 2");
    await send.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: `Invoice sent to ${CLIENT}` })).toBeVisible();

    const mail = mailToClient()!;
    expect(mail.replyTo).toBe("billing@marrow-lisle.example");
    expect(mail.attachments.map((a) => a.filename)).toEqual(["logo.png", expect.stringMatching(/^Invoice .*\.pdf$/)]);
    expect(mail.html).toContain(`cid:${mail.attachments[0]!.cid}`);
    expect(mail.html).toContain(`background:${GREEN}`);
    payUrl = mail.text.match(/https?:\/\/\S+\/pay\/[A-Za-z0-9_-]{43}/)![0];
    if (SHOTS) {
      const pdf = await page.request.get(`${page.url().replace(/\?.*$/, "")}/pdf`);
      expect(pdf.ok()).toBe(true);
      writeFileSync(`${SHOTS}/letterhead-2-invoice.pdf`, await pdf.body());
      const email = await page.context().newPage();
      await email.setContent(mail.html.replace(`cid:${mail.attachments[0]!.cid}`, `data:image/png;base64,${logo.toString("base64")}`));
      await shot(email, "letterhead-3-email");
      await email.close();
    }
  });
});

test("the client's payment page is the firm's", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(payUrl);
  const pay = page.getByRole("button", { name: /^Pay \$/ });
  await expectHydrated(pay);
  await expect(page.getByRole("img", { name: "Marrow & Lisle LLP" })).toBeVisible();
  await expect(page.getByText("400 Elm Street, Suite 2")).toBeVisible();
  await expect(pay).toHaveCSS("background-color", "rgb(15, 118, 110)");
  await shot(page, "letterhead-4-pay");
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await fits(page)).toBe(true);
  await shot(page, "letterhead-5-pay-phone");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await shot(page, "letterhead-6-pay-dark");
});
