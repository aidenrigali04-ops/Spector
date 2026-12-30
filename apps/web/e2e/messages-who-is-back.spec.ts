import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { composer, expectAccessible, log, MESSAGES_AUTH, pageAs, ready, said, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

const lee = async (request: APIRequestContext, does: "joins" | "leaves") => expect((await request.post("/api/messages/e2e", { data: { op: `lee-${does}` } })).ok()).toBe(true);
const shot = async (page: Page, name: string) => {
  if (process.env.SPECTOR_E2E_SHOTS) await page.screenshot({ path: `${process.env.SPECTOR_E2E_SHOTS}/${name}.png` });
};
const start = async (page: Page, ...people: string[]) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await ready(page);
  await sidebar(page).getByRole("button", { name: "New message" }).click();
  const dialog = page.getByRole("dialog", { name: "New message" });
  for (const name of people) {
    await dialog.getByRole("combobox", { name: "To" }).fill(name);
    await dialog.getByRole("option", { name: new RegExp(`^${name}`) }).click();
  }
  await dialog.getByRole("button", { name: "Open conversation" }).click();
  // The page behind the dialog is a conversation too: wait for this one's own name.
  await expect(page.getByRole("heading", { level: 1, name: people.join(", ") })).toBeVisible();
  await ready(page);
};

test.describe("somebody in the firm again", () => {
  // Someone no other spec knows, and nobody signs in as: the other specs find the firm as it was.
  test.afterEach(({ request }) => lee(request, "leaves"));

  test("a group starts afresh with everybody, and the old one stays with those in it", async ({ page, browser, request }) => {
    const s = Date.now();
    await lee(request, "joins");
    await start(page, "Lee Park", "Sam Reyes");
    const old = page.url();
    await send(page, `the lease is signed ${s}`);
    const sam = await pageAs(browser, "sam");
    await sam.goto(old);
    await ready(sam);
    await expect(said(log(sam), `the lease is signed ${s}`)).toBeVisible();
    await composer(sam).fill(`half written ${s}`);

    await lee(request, "leaves");
    await lee(request, "joins");
    await page.reload();
    await ready(page);
    const line = page.getByText(/^Lee Park is back in the firm, but not in this group\./);
    await expect(line).toBeVisible();
    await expectAccessible(page);
    await shot(page, "back-in-firm");
    await composer(page).fill(`shall we meet ${s}`);
    await page.getByRole("button", { name: "Start a new group" }).click();

    // What Dana was writing came along, and the earlier messages are a link away.
    await expect(page).not.toHaveURL(old);
    await expect(page.getByRole("link", { name: "Earlier messages" })).toBeVisible();
    await expect(composer(page)).toHaveValue(`shall we meet ${s}`);
    await expect(line).toHaveCount(0);
    await shot(page, "new-group");

    // Sam has the old one open, and is told there. What they were writing is in the new one.
    const goesOn = sam.getByRole("status").filter({ hasText: "This conversation goes on in a new group." });
    await expect(goesOn).toBeVisible();
    await expect(log(sam).getByText("started a new group with the same people")).toBeVisible();
    await expect(composer(sam)).toHaveCount(0);
    await expectAccessible(sam);
    await shot(sam, "old-group");
    await goesOn.getByRole("link", { name: "Open the new group" }).click();
    await expect(sam).toHaveURL(page.url());
    await expect(composer(sam)).toHaveValue(`half written ${s}`);

    await composer(page).press("Enter");
    await expect(said(log(sam), `shall we meet ${s}`)).toBeVisible();
    await expect(log(sam).getByText(`the lease is signed ${s}`)).toHaveCount(0);
    await page.getByRole("link", { name: "Earlier messages" }).click();
    await expect(page).toHaveURL(old);
    await expect(said(log(page), `the lease is signed ${s}`)).toBeVisible();
    await sam.context().close();
  });

  test("a conversation of two takes them back, on a phone too", async ({ page, request }) => {
    const s = Date.now();
    await lee(request, "joins");
    await start(page, "Lee Park");
    const two = page.url();
    await send(page, `just us ${s}`);
    await lee(request, "leaves");
    await lee(request, "joins");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(two);
    const line = page.getByText("Lee Park is back in the firm. Add them back to this conversation? They’ll see everything in it.");
    await expect(line).toBeVisible();
    await expectAccessible(page);
    await shot(page, "back-phone");
    const add = page.getByRole("button", { name: "Add them back" });
    await expect(async () => {
      await add.click({ timeout: 1_000 });
      await expect(line).toHaveCount(0, { timeout: 2_000 });
    }).toPass();
    await expect(page).toHaveURL(two);
    await expect(composer(page)).toBeFocused();
    await expect(said(log(page), `just us ${s}`)).toBeVisible();
  });
});
