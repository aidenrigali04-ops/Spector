import { expect, test } from "@playwright/test";
import { AUTH_STATE, authenticatorCode, clearInbox, emailedCode, expectAccessible, resetAuthenticator } from "./support";

/*
 * Phase 0's acceptance, end to end: sign in at a fictional firm, see the app shell, run one AI
 * call, and find it in the AI work log with its cost. Marcus Ortiz (Partner, admin) signs in, so
 * Rachel Lee's own authenticator, if you set one up while trying Specter, is left alone.
 */
const MARCUS = "marcus.ortiz@haleortiz.example";

test.beforeAll(async () => {
  await resetAuthenticator(MARCUS);
});

test("an admin signs in with two steps, runs a test call, and finds it in both logs", async ({ page }) => {
  // Signing in a second time can wait out a 30-second authenticator window.
  test.setTimeout(120_000);

  // A signed-out visitor goes to sign-in, which remembers where they were going.
  await page.goto("/settings/ai");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings%2Fai$/);
  await expect(page.getByRole("heading", { name: "Sign in to Specter" })).toBeVisible();
  await expectAccessible(page);

  // First step: a code by email.
  await clearInbox(MARCUS);
  await page.getByLabel("Work email").fill(MARCUS);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("Code from the email").fill(await emailedCode(MARCUS));

  // Second step: set up an authenticator app, then enter its code.
  await expect(page.getByRole("heading", { name: "Add a second step" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  await expect(page.getByRole("heading", { name: "Scan with your authenticator app" })).toBeVisible();
  await expectAccessible(page);
  const secret = await page.getByTestId("totp-secret").getAttribute("data-secret");
  expect(secret).toBeTruthy();
  // Signing in loads the app afresh, so nothing kept in memory from before (another person's
  // previews on a shared computer, say) carries into the new session.
  await page.evaluate(() => Object.assign(window, { beforeSignIn: true }));
  await page.getByLabel("Code from the app").fill(await authenticatorCode(secret!));

  // Signed in, back where they were going, inside the app shell.
  await expect(page).toHaveURL(/\/settings\/ai$/);
  await expect(page.getByRole("heading", { name: "AI work log" })).toBeVisible();
  expect(await page.evaluate(() => "beforeSignIn" in window)).toBe(false);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Account: Marcus Ortiz" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Workspace: Hale & Ortiz LLP" })).toBeVisible();

  // One AI call, and it lands at the top of the work log with who asked and what it cost.
  await page.getByRole("button", { name: "Run a test call" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Test call done|Claude replied/ })).toBeVisible();
  const newest = page.getByRole("row").nth(1);
  await expect(newest).toContainText("Marcus Ortiz");
  await expect(newest).toContainText("Test call");
  await expect(newest).toContainText(/\$\d+\.\d{2}/);
  await expectAccessible(page);

  await newest.getByRole("button", { name: /^Details of the test call/ }).click();
  const details = page.getByRole("dialog");
  await expect(details).toContainText("Asked by");
  await expect(details).toContainText("Marcus Ortiz");
  await expect(details).toContainText("Tokens");
  await expect(details).toContainText("Cost");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();

  // The audit log has the sign-in, the new authenticator, and the AI run.
  await page.goto("/settings/audit");
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  for (const what of ["Ran test call", "Signed in", "Set up an authenticator app for two-step sign-in"]) {
    await expect(page.getByRole("row").filter({ hasText: what }).filter({ hasText: "Marcus Ortiz" }).first()).toBeVisible();
  }
  await expectAccessible(page);

  // Signing out and back in asks for the authenticator's code: the setup isn't offered again.
  await page.getByRole("button", { name: /^Account: Marcus Ortiz/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Specter" })).toBeVisible();
  await clearInbox(MARCUS);
  await page.getByLabel("Work email").fill(MARCUS);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Code from the email").fill(await emailedCode(MARCUS));
  await expect(page.getByRole("heading", { name: "Enter your authenticator code" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("Code from the app").fill(await authenticatorCode(secret!));
  await expect(page.getByRole("button", { name: /^Account: Marcus Ortiz/ })).toBeVisible();
  await expect(page).not.toHaveURL(/\/sign-in/);
});

test("an address without an account gets the same answer as one with an account", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Work email").fill("nobody@elsewhere.example");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText("If nobody@elsewhere.example has a Specter account")).toBeVisible();
});

test.describe("signed in, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("sign-in's next never leads off Specter, however it's spelled", async ({ page, baseURL }) => {
    // Browsers drop tabs and newlines from an address and read a backslash as "/": each of these is another site.
    const offSite = ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\t\\evil.example", "/..//evil.example"];
    for (const next of offSite) {
      const res = await page.request.get(`/sign-in?next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
      expect(res.status(), JSON.stringify(next)).toBe(307);
      expect(new URL(res.headers().location!, baseURL).origin, JSON.stringify(next)).toBe(new URL(baseURL!).origin);
    }
  });
});
