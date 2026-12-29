import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, clientIdByName, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * The Spector brief (M1, Slice 6), on local mode's seeded firm. Dana opens the Bellhaven dispute, where nothing is
 * written until it's asked for, logs a call from two weeks ago, and asks: what's next, what's waiting and what changed
 * since that call, each sentence linked to its record. The client's page has its own, and a question goes on in the chat
 * with the record in it. On a phone it fits. The answers are recordings (packages/evals/fixtures/features/clients-brief.json),
 * so this is the page and its links, not what a model would say. What Spector is given, and who may ask, is proven in
 * src/server/crm/brief-route.test.ts.
 */

const brief = (page: Page) => page.getByRole("region", { name: "Spector brief" }).filter({ visible: true });
const written = (page: Page) => brief(page).getByRole("group", { name: "Brief" });
const twoWeeksAgo = () => new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);

async function openMatter(page: Page): Promise<void> {
  await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
  await expectHydrated(brief(page).getByRole("button", { name: "Write the brief" }));
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("a matter's brief is written when it's asked for, with each sentence linked, and goes on in the chat", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/crm/brief") && asked.push(r.url())));
  await openMatter(page);
  expect(asked).toEqual([]);
  await expectAccessible(page);
  await shot(page, "brief-1-before");

  // A call that connected is the last contact.
  await page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name: "Call" }).click();
  const call = page.getByRole("dialog", { name: "Log call" });
  await call.getByRole("combobox", { name: "Outcome" }).click();
  await page.getByRole("option", { name: "Connected" }).click();
  await call.getByLabel("Date").fill(twoWeeksAgo());
  await call.getByRole("textbox", { name: "Notes" }).fill("Marcus asked when the motion is heard.");
  await call.getByRole("button", { name: "Log call" }).click();
  await expect(call).toBeHidden();

  await brief(page).getByRole("button", { name: "Write the brief" }).click();
  await expect(written(page)).toContainText("What's next");
  await expect(written(page)).toContainText("The motion to compel is heard next, at the courthouse in Room 412.");
  await expect(written(page).getByRole("heading", { name: /^Since the last contact, a call on / })).toBeVisible();
  await expect(written(page)).toContainText("Everyone has signed the engagement letter.");
  const hearing = written(page).getByRole("link", { name: /^Open Hearing: motion to compel, / });
  await expect(hearing).toHaveAttribute("href", /^\/calendar\/event\//);
  expect(asked).toHaveLength(1);
  await expectAccessible(page);
  await shot(page, "brief-2-matter");

  // It's still there after another tab of the record, and gone once it's dismissed.
  await page.getByRole("tab", { name: "Activities" }).click();
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(written(page)).toContainText("Everyone has signed the engagement letter.");
  await brief(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(brief(page).getByRole("button", { name: "Write the brief" })).toBeFocused();
  expect(asked).toHaveLength(1);

  // A question goes on in the chat, with the matter in it.
  await brief(page).getByRole("button", { name: "Ask in chat" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText(CONTRACT.name).filter({ visible: true }).first()).toBeVisible();
});

test("a client's brief reads the client and its open matters", async ({ page }) => {
  await page.goto(`/clients/${await clientIdByName(BELLHAVEN)}`);
  await expectHydrated(brief(page).getByRole("button", { name: "Write the brief" }));
  await brief(page).getByRole("button", { name: "Write the brief" }).click();
  await expect(written(page)).toContainText("Invoice ML-2026-0141 is past due, with $8,635.00 still owed.");
  await expect(written(page).getByRole("link", { name: /^Open Invoice ML-2026-0141/ })).toBeVisible();
  await expectAccessible(page);
  await shot(page, "brief-3-client");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the brief fits, before and after it's written", async ({ page }) => {
    await openMatter(page);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await brief(page).getByRole("button", { name: "Write the brief" }).click();
    await expect(written(page)).toContainText("What's next");
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await shot(page, "brief-4-phone");
  });
});
