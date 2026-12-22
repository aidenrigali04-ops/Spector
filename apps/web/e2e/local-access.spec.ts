import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, LEASE, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * Shares and access requests (firm setup, slice 4), on local mode's seeded firm. Sam isn't on the lease renewal's
 * team, so its link shows "not available" with Ask for access. Dana approves from Settings → Access with an end
 * day; Sam then opens the matter and sees the share with you. Dana confirms the access review and ends the share,
 * and the matter closes to Sam again. Priya asks for the walled acquisition; Dana declines, and Priya's own list
 * never names the matter. Refusals, expiry, client shares and conflict requests are in
 * packages/db/test/access-shares.test.ts.
 */

const NOTE = "Covering the Pier 4 closing while Priya is out";

async function openAccess(page: Page) {
  await page.goto("/settings/access");
  await expect(page.getByRole("heading", { name: "Access", level: 1 })).toBeVisible();
}

async function ask(page: Page, matterId: string, note: string) {
  await page.goto(`/matters/${matterId}`);
  await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
  const askButton = page.getByRole("button", { name: "Ask for access" });
  await expectHydrated(askButton);
  await askButton.click();
  const form = page.getByRole("form", { name: "Ask for access" });
  await form.getByLabel("Why you need it").fill(note);
  await form.getByRole("button", { name: "Send request" }).click();
  // The toast says it too; the page's own line replaces the form.
  await expect(page.locator("#content").getByRole("status").filter({ hasText: /^Asked\./ })).toBeVisible();
}

test.describe.configure({ mode: "serial" });
// The server compiles Settings → Access and the matter pages on first open.
test.setTimeout(180_000);

test.describe("asking for a team-only matter", () => {
  test.describe("Sam asks", () => {
    test.use({ storageState: AUTH_STATE.sam });
    test("the lease renewal isn't available; Sam asks its lead", async ({ page }) => {
      await ask(page, await matterIdByNumber(LEASE.number), NOTE);
      await openAccess(page);
      const mine = page.getByRole("region", { name: "Your requests" });
      await expect(mine.getByRole("listitem").filter({ hasText: "A matter you can't open yet" }).filter({ hasText: "Waiting" }).first()).toBeVisible();
    });
  });

  test.describe("Dana approves until a day", () => {
    test.use({ storageState: AUTH_STATE.dana });
    test("the request waits in Settings → Access with its reason; approve with an end day", async ({ page }) => {
      await openAccess(page);
      const request = page.getByRole("listitem", { name: `Sam Reyes asks for ${LEASE.label}` }).first();
      await expect(request).toContainText(NOTE);
      await expect(request).toContainText("from a link");
      await expectAccessible(page);
      await request.getByLabel("Until, for Sam Reyes").fill("2027-06-30");
      await expectHydrated(request.getByRole("button", { name: "Approve" }));
      await request.getByRole("button", { name: "Approve" }).click();
      await expect(page.getByText("Approved. They can open the matter now.")).toBeVisible();
    });
  });

  test.describe("Sam opens it", () => {
    test.use({ storageState: AUTH_STATE.sam });
    test("the matter opens, and Settings → Access shows the share and its end day", async ({ page }) => {
      await page.goto(`/matters/${await matterIdByNumber(LEASE.number)}`);
      await expect(page.getByRole("heading", { name: LEASE.name }).first()).toBeVisible();
      await openAccess(page);
      const shared = page.getByRole("region", { name: "Shared with you" });
      await expect(shared.getByRole("listitem").filter({ hasText: LEASE.label })).toContainText("Until Jun 30, 2027 · shared by Dana Okafor");
      await expect(page.getByRole("region", { name: "Your requests" }).getByRole("listitem").filter({ hasText: LEASE.label }).first()).toContainText("Approved");
    });
  });

  test.describe("Dana reviews and ends it", () => {
    test.use({ storageState: AUTH_STATE.dana });
    test("the review lists the share; confirm the list, then end the share", async ({ page }) => {
      await openAccess(page);
      const review = page.getByRole("region", { name: "Who can see what" });
      const row = review.getByRole("row").filter({ hasText: "Sam Reyes" }).filter({ hasText: LEASE.label }).filter({ hasText: "Shared" });
      await expect(row).toContainText("Until Jun 30, 2027");
      await expect(review.getByRole("row").filter({ hasText: "Priya Natarajan" }).filter({ hasText: LEASE.label }).first()).toBeVisible();

      await expectHydrated(page.getByRole("button", { name: "Confirm this list" }));
      await page.getByRole("button", { name: "Confirm this list" }).click();
      await expect(page.getByText("Access review recorded.")).toBeVisible();
      await expect(review).toContainText(/Last confirmed .* by Dana Okafor/);

      await row.getByRole("button", { name: `End Sam Reyes's share of ${LEASE.label}` }).click();
      await expect(page.getByText("Share ended.")).toBeVisible();
      await expect(row).toHaveCount(0);
    });
  });

  test.describe("Sam is out again", () => {
    test.use({ storageState: AUTH_STATE.sam });
    test("the lease renewal isn't available once the share ends", async ({ page }) => {
      await page.goto(`/matters/${await matterIdByNumber(LEASE.number)}`);
      await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
    });
  });
});

test.describe("asking for a walled matter", () => {
  test.describe("Priya asks", () => {
    test.use({ storageState: AUTH_STATE.priya });
    test("the walled acquisition reads the same as any missing matter; Priya asks", async ({ page }) => {
      await ask(page, await matterIdByNumber(ACQUISITION.number), "Diligence binder index");
    });
  });

  test.describe("Dana declines", () => {
    test.use({ storageState: AUTH_STATE.dana });
    test("the request names the walled matter for its lead; decline", async ({ page }) => {
      await openAccess(page);
      const request = page.getByRole("listitem", { name: `Priya Natarajan asks for ${ACQUISITION.label}` }).first();
      await expectHydrated(request.getByRole("button", { name: "Decline" }));
      await request.getByRole("button", { name: "Decline" }).click();
      await expect(page.getByText("Request declined.")).toBeVisible();
    });
  });

  test.describe("Priya sees the answer", () => {
    test.use({ storageState: AUTH_STATE.priya });
    test("declined, and the matter is still never named", async ({ page }) => {
      await openAccess(page);
      const mine = page.getByRole("region", { name: "Your requests" });
      await expect(mine.getByRole("listitem").filter({ hasText: "Declined" }).first()).toContainText("A matter you can't open yet");
      await expect(page.getByText(ACQUISITION.name)).toHaveCount(0);
      // Not an owner or admin: no review, no client shares.
      await expect(page.getByRole("region", { name: "Who can see what" })).toHaveCount(0);
    });
  });
});
