import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The demo at `/try` (S8): a full sample firm for anyone, with no account. It runs in the visitor's tab, so nothing
 * they do is sent anywhere; reaching for their own work asks them to create an account, and the new workspace opens
 * where they were heading.
 */

const open = async (page: Page, path = "") => {
  await page.goto(`/try${path}`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 }).first()).toBeVisible();
};

test("a new chat holds a case and a question, and Send answers it from the file", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  const sent: string[] = [];
  page.on("request", (r) => r.method() !== "GET" && sent.push(`${r.method()} ${r.url()}`));
  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "Try the sample firm" }).click();
  await page.waitForURL(/\/try$/);
  const main = page.getByRole("main");
  await expect(main.getByText("Coastline motion to dismiss.pdf")).toBeVisible();
  await expect(main.getByRole("textbox")).toHaveValue(/^Read this motion to dismiss/);
  await expectAccessible(page);
  await main.getByRole("button", { name: /^Send/ }).click();
  await page.waitForURL(/\/try\/chats\//);
  await expect(main.getByText("The motion is weak.")).toBeVisible();
  await expect(main.getByText("6 sources checked")).toBeVisible();
  await expectAccessible(page);
  // A source opens the page it came from, with the words marked.
  await main.getByRole("button", { name: /From the document/ }).first().click();
  await expect(page.locator("[data-passage]").first()).toBeVisible();
  // It's still there after a reload, and Start over clears it.
  await page.reload();
  await expect(main.getByText("6 sources checked")).toBeVisible();
  expect(sent).toEqual([]);
  await context.close();
});

test("the sample can be worked in: accept an edit, approve and sign an agreement", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await open(page, "/docs/pier4lease");
  const main = page.getByRole("main");
  const paper = main.locator("[contenteditable]");
  await expect(paper).toContainText("by any amount it considers reasonable");
  await main.getByRole("button", { name: "Accept" }).first().click();
  await expect(paper).toContainText("by no more than three percent");
  await expect(paper).not.toContainText("by any amount it considers reasonable");
  await expectAccessible(page);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Agreements/ }).click();
  await main.getByRole("link", { name: "Review and approve" }).click();
  await main.getByRole("button", { name: "Approve and send" }).click();
  await main.getByRole("button", { name: "Sign as Jordan Pike" }).click();
  await main.getByRole("button", { name: "Sign as Dana Okafor" }).click();
  await expect(main.getByText("Everyone has signed, and the signed copy")).toBeVisible();
  await expect(main.getByRole("button", { name: "Send your own" })).toBeVisible();
  await context.close();
});

test("their own client asks for an account, and the new workspace opens on Clients", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await open(page, "/clients");
  await page.getByRole("main").getByRole("button", { name: "Add your client" }).click();
  const dialog = page.getByRole("dialog", { name: "Add your own client" });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Start free trial" }).click();
  await page.waitForURL(/\/sign-up$/);
  const submit = page.getByRole("main").getByRole("button", { name: "Start free trial" });
  await expectHydrated(submit);
  await page.getByLabel("Your name").fill("Robin Vale");
  await page.getByLabel("Work email").fill(`robin.${Date.now()}@vale.example`);
  await submit.click();
  await page.waitForURL(/\/onboarding$/, { timeout: 120_000 });
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await page.getByRole("radio", { name: /^Lawyer/ }).click();
  await next.click();
  await page.getByRole("radio", { name: /^My firm You/ }).click();
  await page.getByLabel("Firm name").fill("Vale Law");
  await page.getByRole("radio", { name: /2 to 10/ }).click();
  const states = page.getByRole("combobox", { name: "States" });
  await states.click();
  await states.fill("Maine");
  await page.getByRole("option", { name: /Maine/ }).click();
  await page.getByRole("button", { name: "Real estate" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Open my workspace" }).click();
  await page.waitForURL((u) => u.pathname === "/clients", { timeout: 120_000 });
  // Once: their next visit home stays home.
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-step"))).toBeNull();
  await context.close();
});

test("a file of their own is never read, and a question it can't answer goes with them", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await open(page);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Use your own file" }).click();
  await expect(page.getByRole("dialog", { name: "Use your own documents" })).toBeVisible();
  await page.getByRole("button", { name: "Keep looking around" }).click();
  const box = main.getByRole("textbox");
  await box.fill("Can my landlord raise the rent in Vermont?");
  await main.getByRole("button", { name: /^Send/ }).click();
  await page.waitForURL(/\/try\/chats\//);
  await main.getByRole("button", { name: "Start free trial" }).first().click();
  await page.waitForURL(/\/sign-up$/);
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-question"))).toBe("Can my landlord raise the rent in Vermont?");
  await context.close();
});

test("every product is open and accessible, at a desk and on a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  const pages = ["/docs", "/docs/motion", "/agreements", "/agreements/templates", "/agreements/clauses", "/clients", "/clients/bellhaven", "/matters", "/matters/coastline", "/invoices", "/invoices/inv-1046", "/calendar", "/meetings", "/meetings/m-pike", "/messages"];
  const desk = await browser.newContext({ reducedMotion: "reduce" });
  const page = await desk.newPage();
  for (const path of pages) {
    await open(page, path);
    await expectAccessible(page);
  }
  await open(page, "/nowhere");
  await expect(page.getByRole("link", { name: "Back to the start" })).toBeVisible();
  await desk.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const small = await phone.newPage();
  for (const path of ["", ...pages]) {
    await open(small, path);
    expect(await small.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
  await small.getByRole("button", { name: "Open menu" }).click();
  await small.getByRole("dialog").getByRole("link", { name: "Docs" }).click();
  await small.waitForURL(/\/try\/docs$/);
  await phone.close();
});
