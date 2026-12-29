import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, LEASE, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * Shares and access requests (firm setup, slices 4 and 4b), on local mode's seeded firm. Sam isn't on the lease
 * renewal's team, so its link shows "not available" with Ask for access. Dana's notices say Sam asked, and open
 * Settings → Access, where Dana approves with an end day; Sam's say so and open the matter, and Settings → Access
 * shows the share. Dana confirms the access review and ends the share, and the matter closes to Sam again. Priya asks
 * for the walled acquisition; Dana declines, and neither Priya's notice nor their own list ever names the matter.
 * Refusals, expiry, client shares and conflict requests are in packages/db/test/access-shares.test.ts; who is told is
 * in access-notices.test.ts.
 */

const NOTE = "Covering the Pier 4 closing while Priya is out";
const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function openAccess(page: Page) {
  await page.goto("/settings/access");
  await expect(page.getByRole("heading", { name: "Access", level: 1 })).toBeVisible();
}

/** The member's latest notice with these words, with the rail's panel open on it. */
async function notice(page: Page, words: string) {
  await page.goto("/matters");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  const found = page.getByRole("dialog", { name: "Notifications" }).getByRole("link").filter({ hasText: words }).first();
  await expect(found).toBeVisible();
  return found;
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
    test("a notice says Sam asked and why; it opens Settings → Access, where Dana approves with an end day", async ({ page }) => {
      const asked = await notice(page, `Sam Reyes asked for access to ${LEASE.name}`);
      await expect(asked).toContainText(NOTE);
      await expectAccessible(page);
      await shot(page, "access-1-asked");
      await asked.click();
      await expect(page).toHaveURL(/\/settings\/access$/);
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
    test("a notice says so and opens the matter, and Settings → Access shows the share and its end day", async ({ page }) => {
      const approved = await notice(page, `Dana Okafor gave you access to ${LEASE.name}`);
      await shot(page, "access-2-approved");
      await approved.click();
      await expect(page).toHaveURL(new RegExp(`/matters/${await matterIdByNumber(LEASE.number)}$`));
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
    test("declined, and the matter is still never named, nor who declined it", async ({ page }) => {
      const declined = await notice(page, "Your request for access was declined");
      await expect(declined).toContainText("You wrote: “Diligence binder index”");
      await expect(declined).not.toContainText(/Dana|Ridgeway/);
      await expectAccessible(page);
      await shot(page, "access-3-declined");
      await declined.click();
      await expect(page).toHaveURL(/\/settings\/access$/);
      const mine = page.getByRole("region", { name: "Your requests" });
      await expect(mine.getByRole("listitem").filter({ hasText: "Declined" }).first()).toContainText("A matter you can't open yet");
      await expect(page.getByText(ACQUISITION.name)).toHaveCount(0);
      // Not an owner or admin: no review, no client shares.
      await expect(page.getByRole("region", { name: "Who can see what" })).toHaveCount(0);
    });
  });
});
