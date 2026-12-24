import { expect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, type Person } from "./docs-support";

/*
 * Profiles inside the firm (S3), on the local-mode server with the seeded firm. Dana (the owner) turns on approvals
 * and publishes her own profile at once; Sam's copy waits, Dana turns it down with a note, Sam reads it and sends it
 * again with a sentence Spector pointed out (S7), and Dana sees which one before she approves it. Priya finds a
 * colleague in the team directory by practice area and opens their profile.
 */

test.describe.configure({ mode: "serial" });

async function as(browser: Browser, who: Person): Promise<Page> {
  const context = await browser.newContext({ storageState: AUTH_STATE[who] });
  return context.newPage();
}

async function openProfile(page: Page) {
  await page.goto("/settings/profile");
  await expect(page.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Save profile" }));
}

/** A photo drawn in the page as a PNG: the editor crops it square and shrinks it to a JPEG before it is sent. */
async function drawnPhoto(page: Page, width: number, height: number) {
  const data = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement("canvas");
      c.width = w!;
      c.height = h!;
      const x = c.getContext("2d")!;
      x.fillStyle = "#2457f5";
      x.fillRect(0, 0, w!, h!);
      x.fillStyle = "#ffffff";
      x.beginPath();
      x.arc(w! / 2, h! * 0.4, Math.min(w!, h!) / 4, 0, Math.PI * 2);
      x.fill();
      return c.toDataURL("image/png").split(",")[1]!;
    },
    [width, height],
  );
  return { name: "photo.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

async function fillProfile(page: Page, headline: string, area: string) {
  await page.getByRole("switch", { name: "I'm a practicing lawyer" }).click();
  await page.getByLabel("Headline").fill(headline);
  await page.getByRole("group", { name: "Practice areas" }).getByRole("button", { name: area }).click();
  await page.getByRole("radio", { name: /^Public/ }).click();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
}

test("an owner turns on approvals and publishes her own profile straight away", async ({ browser }) => {
  const page = await as(browser, "dana");
  await openProfile(page);
  const rule = page.getByRole("switch", { name: "Approve profiles before they're published" });
  await expect(rule).toHaveAttribute("aria-checked", "false");
  await rule.click();
  await expect(rule).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Nothing is waiting. New copies show up here.")).toBeVisible();

  // A photo saves on its own: too small is refused, a real one shows in the preview at once.
  const file = page.locator('input[type="file"][name="photo"]');
  await file.setInputFiles(await drawnPhoto(page, 90, 90));
  await expect(page.getByText("That photo is too small. Use one at least 128 pixels wide.")).toBeVisible();
  await file.setInputFiles(await drawnPhoto(page, 900, 600));
  await expect(page.getByText("Photo saved.", { exact: true })).toBeVisible();
  const preview = page.getByRole("complementary", { name: "Preview" });
  const shown = preview.locator('img[src^="/api/profile/photos/"]');
  await expect(shown).toBeVisible();
  // Stored square, at most 512 pixels a side.
  await expect.poll(() => shown.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([512, 512]);
  await expect(page.getByRole("button", { name: "Change photo" })).toBeVisible();

  await fillProfile(page, "Employment lawyer for growing companies", "Employment");
  // The preview is the colleague's view: the headline and practice area show as typed.
  await expect(preview.getByText("Employment lawyer for growing companies")).toBeVisible();
  await page.getByRole("button", { name: "Publish profile" }).click();
  await expect(page.getByText("Published.", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Live · Public$/)).toBeVisible();
  await expectAccessible(page);
});

test("a lawyer's copy waits, is turned down with a note, then approved", async ({ browser }) => {
  const sam = await as(browser, "sam");
  await openProfile(sam);
  await fillProfile(sam, "Trial lawyer for business disputes", "Litigation");
  await sam.getByRole("button", { name: "Publish profile" }).click();
  await expect(sam.getByText("Sent to your firm's owners and admins for approval.")).toBeVisible();
  await expect(sam.getByText("Waiting for approval")).toBeVisible();
  // Approvals are for owners and admins only.
  await expect(sam.getByRole("heading", { name: "Profile approvals" })).toHaveCount(0);

  const dana = await as(browser, "dana");
  await openProfile(dana);
  await expect(dana.getByRole("heading", { name: /Waiting for you/ })).toContainText("(1)");
  await dana.getByRole("button", { name: "Read copy" }).click();
  await expect(dana.getByText("Trial lawyer for business disputes")).toBeVisible();
  await dana.getByRole("button", { name: "Turn down" }).click();
  await dana.getByLabel(/Tell them what to change/).fill("Add the courts you appear in.");
  await expectAccessible(dana);
  await dana.getByRole("button", { name: "Turn down" }).click();
  await expect(dana.getByText(/turned down\. They'll see your note/)).toBeVisible();

  await openProfile(sam);
  await expect(sam.getByText("Turned down")).toBeVisible();
  await expect(sam.getByText("Your firm's note: Add the courts you appear in.")).toBeVisible();
  await sam.getByRole("textbox", { name: "About" }).fill("I appear in federal court, and I've never lost a jury trial.");
  await sam.getByRole("button", { name: "Save profile" }).click();
  await expect(sam.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(sam.getByRole("button", { name: "Publish profile" })).toBeDisabled();
  await sam.getByRole("checkbox", { name: "I've read this, and what my page says is right." }).click();
  await sam.getByRole("button", { name: "Publish profile" }).click();
  await expect(sam.getByText("Sent to your firm's owners and admins for approval.")).toBeVisible();

  await openProfile(dana);
  await dana.getByRole("button", { name: "Read copy" }).click();
  await expect(dana.getByText("Spector pointed them out, and Sam kept them.")).toBeVisible();
  await expect(dana.getByText(/May read as a promise about the result/)).toBeVisible();
  await dana.getByRole("button", { name: "Approve and publish" }).click();
  await expect(dana.getByText(/approved and live\./)).toBeVisible();

  await openProfile(sam);
  await expect(sam.getByText(/^Live · Public$/)).toBeVisible();
});

test("the team directory finds a colleague by practice area and opens their profile", async ({ browser }) => {
  const page = await as(browser, "priya");
  await page.goto("/settings/members");
  await expect(page.getByRole("link", { name: "People" })).toHaveAttribute("aria-current", "page");
  const search = page.getByRole("searchbox", { name: "Find a colleague" });
  await expectHydrated(search);
  await expect(page.getByText("3 people")).toBeVisible();
  await search.fill("litigation");
  await expect(page.getByText("1 of 3")).toBeVisible();
  await search.fill("tax law");
  await expect(page.getByText(/No one at the firm matches/)).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByText("3 people")).toBeVisible();
  await expectAccessible(page);

  // Dana's photo shows on her tile for her colleagues.
  const tile = page.getByRole("link", { name: /Dana Okafor/ });
  await expect.poll(() => tile.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(512);
  await tile.click();
  // The first visit compiles the page under next dev.
  await expect(page).toHaveURL(/\/settings\/members\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Dana Okafor" })).toBeAttached();
  // The directory stays mounted, hidden, after the move (Next keeps the last page): read inside the profile card.
  const card = page.getByRole("article");
  await expect(card.getByText("Employment lawyer for growing companies")).toBeVisible();
  await expect(card.getByText("dana@example.com")).toBeVisible();
  await expect(card.locator('img[src^="/api/profile/photos/"]')).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit your profile" })).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Team", exact: true }).first().click();
  await page.getByRole("link", { name: "Roles" }).click();
  await expect(page).toHaveURL(/view=roles/);
  await expect(page.getByRole("link", { name: "Roles" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table")).toBeVisible();
});
