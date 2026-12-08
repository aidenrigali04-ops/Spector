import { test as setup } from "@playwright/test";
import { AUTH_STATE, signInAs } from "./docs-support";

/*
 * Signs Dana Okafor (the firm's owner) and Priya Natarajan (a paralegal, walled off from the Ridgeway
 * acquisition) in once, through main's local "Sign in as", and keeps each session in a file for the Docs specs.
 */
setup("sign in Dana", async ({ page }) => {
  await signInAs(page, "Dana");
  await page.context().storageState({ path: AUTH_STATE.dana });
});

setup("sign in Priya", async ({ page }) => {
  await signInAs(page, "Priya");
  await page.context().storageState({ path: AUTH_STATE.priya });
});
