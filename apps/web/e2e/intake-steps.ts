import { expect, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/** Fills in a firm's intake form, a step at a time, and sends it. The page is at the form already. */
export async function sendIntake(
  page: Page,
  said: { business?: boolean; help: string; others?: string[]; name: string; email: string },
  { check = false }: { check?: boolean } = {},
): Promise<void> {
  const title = page.getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: "Continue" });
  await expect(title).toHaveText(/^Contact /);
  await expectHydrated(next);
  if (said.business) {
    await page.getByText("A business", { exact: true }).click();
    await expect(page.getByLabel("A business")).toBeChecked();
  }
  await page.getByLabel("What do you need help with?").fill(said.help);
  await next.click();

  await expect(title).toHaveText("Who else is involved?");
  for (const [i, name] of (said.others ?? []).entries()) {
    if (i) await page.getByRole("button", { name: "Add someone else" }).click();
    await page.getByLabel("Person or business").nth(i).fill(name);
  }
  if (check) await expectAccessible(page);
  await next.click();

  await expect(title).toHaveText("How can we reach you?");
  await page.getByLabel(said.business ? "Business name" : "Your name").fill(said.name);
  await page.getByLabel("Email").fill(said.email);
  if (check) await expectAccessible(page);
  await page.getByRole("button", { name: "Send to the firm" }).click();
  await expect(title).toHaveText(/^Thank you/);
  await expect(page.getByText(/ has your message\./)).toBeVisible();
}
