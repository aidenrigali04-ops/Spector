import { expect, test as setup } from "@playwright/test";
import { AUTH_STATE, EMAIL, signIn, testData } from "./acceptance-support";

/*
 * Plants Hale & Ortiz LLP and Northgate Law PLLC in the run's fresh local database, once, then signs Rachel Lee (Hale
 * & Ortiz's owner), Marcus Ortiz (a partner there) and Avery Chen (Northgate's owner) in and keeps each session in a
 * file for the acceptance specs.
 */
setup("plant the seeded firms", async () => {
  const seeded = await testData<{ firmId: string; secondFirmId: string }>({ op: "seed" });
  expect(seeded.firmId).not.toBe(seeded.secondFirmId);
});

for (const person of ["rachel", "marcus", "avery"] as const) {
  setup(`sign ${person} in`, async ({ page }) => {
    await signIn(page, EMAIL[person]);
    await page.goto("/clients");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await page.context().storageState({ path: AUTH_STATE[person] });
  });
}
