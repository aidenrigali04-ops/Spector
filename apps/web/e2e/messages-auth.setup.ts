import { expect, test as setup } from "@playwright/test";
import { MESSAGES_AUTH } from "./messages-support";

/*
 * Signs Dana, Sam and Priya in once, through local mode's "Sign in as", for the Messages specs. The first one waits
 * for the dev server to compile sign-in and the shell, which takes minutes on a busy machine.
 */
for (const [who, first] of [
  ["dana", "Dana"],
  ["sam", "Sam"],
  ["priya", "Priya"],
] as const) {
  setup(`sign in ${first}`, async ({ page }) => {
    await page.goto("/sign-in", { timeout: 240_000 });
    await page.getByRole("button", { name: `Sign in as ${first}` }).click({ timeout: 120_000 });
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 180_000 });
    await page.context().storageState({ path: MESSAGES_AUTH[who] });
    if (who !== "dana") return;
    // Warms what the specs open first, so no test waits on a compile: Messages, a channel with its live stream, and
    // a matter's record.
    await page.goto("/messages", { timeout: 240_000, waitUntil: "commit" });
    await expect(page.getByRole("log")).toBeVisible({ timeout: 240_000 });
    await page.goto("/matters/5eed0000-0000-4000-8000-00000000a771", { timeout: 240_000 });
    await expect(page.getByRole("button", { name: "Actions", exact: true })).toBeVisible({ timeout: 240_000 });
    // The lease renewal's channel, not the contract dispute's: opening a channel reads it, and the dispute's two
    // unread messages are what the sidebar spec looks for.
    await page.goto("/messages/for/matter/5eed0000-0000-4000-8000-00000000a772", { timeout: 240_000, waitUntil: "commit" });
    await expect(page.getByRole("log")).toBeVisible({ timeout: 240_000 });
  });
}
