import { expect, type Page } from "@playwright/test";

/** Opens a page whose scripts wait until what this returns is called: they come all at once, or `apart` ms after each other, in the order they were asked for. */
export async function openAsleep(page: Page, path: string, apart = 0): Promise<() => void> {
  let wake = () => {};
  const held = new Promise<void>((done) => (wake = done));
  let nth = 0;
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    const wait = apart * nth++;
    await held;
    if (wait) await new Promise((done) => setTimeout(done, wait));
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return wake;
}
