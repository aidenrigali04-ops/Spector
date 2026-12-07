import { test as setup } from "@playwright/test";
import { AUTH_STATE, signIn } from "./support";

/*
 * Signs people in once, before the tests that need them, and keeps each session in a file.
 * Rachel Lee works at Hale & Ortiz LLP (150 clients); Avery Chen runs Northgate Law PLLC, which
 * has none. Marcus Ortiz signs himself in inside phase0.spec.ts, so his session isn't needed here.
 */
setup("sign in Rachel Lee", async ({ page }) => {
  await signIn(page, "rachel.lee@haleortiz.example");
  await page.context().storageState({ path: AUTH_STATE.rachel });
});

setup("sign in Avery Chen", async ({ page }) => {
  await signIn(page, "avery.chen@northgatelaw.example");
  await page.context().storageState({ path: AUTH_STATE.avery });
});
