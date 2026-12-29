import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The demo at `/try` (S8): a full sample firm for anyone, with no account. It runs in the visitor's tab, so nothing
 * they do is sent anywhere; reaching for their own work asks them to create an account, and the new workspace opens
 * where they were heading. Its chat is the product's own box and thread (S27), answered from the sample.
 */

const open = async (page: Page, path = "") => {
  await page.goto(`/try${path}`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 }).first()).toBeVisible();
};
const box = (page: Page) => page.getByRole("main").getByRole("combobox", { name: "Message Spector" });
/** Takes the case and the first question out of a new chat, and writes something else. */
async function write(page: Page, text: string) {
  await expect(box(page)).toContainText("Read this motion to dismiss");
  await box(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(text);
}
/** What the page has asked a server to do, or to answer. A visitor of the sample asks for nothing. */
function sent(page: Page): string[] {
  const calls: string[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (r.method() !== "GET" || pathname.startsWith("/api/")) calls.push(`${r.method()} ${pathname}`);
  });
  return calls;
}

test("a new chat holds a case and a question, and the box answers it from the file", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  const calls = sent(page);
  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "Try the sample firm" }).click();
  await page.waitForURL(/\/try$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Remove Coastline motion to dismiss.pdf" })).toBeVisible();
  await expect(box(page)).toContainText("Read this motion to dismiss");
  await expectAccessible(page);
  await main.getByRole("button", { name: "Review file", exact: true }).click();
  await page.waitForURL(/\/try\/chats\//);
  await expect(main.getByText("The motion is weak.")).toBeVisible();
  await expect(main.getByText("6 sources checked")).toBeVisible();
  await expectAccessible(page);
  // A source opens the page it came from, with the words marked. The keyboard goes there, to read on with, and back when it closes.
  const source = main.getByRole("button", { name: "From the document" }).first();
  await source.click();
  await expect(page.locator("[data-passage]").first()).toBeVisible();
  await expect(page.getByRole("group", { name: "The document" })).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  // The answer is still there after a reload.
  await page.reload();
  await expect(main.getByText("6 sources checked")).toBeVisible();
  expect(calls).toEqual([]);
  await context.close();
});

test("what is pressed before the page has woken up is done once it has, and once", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const main = page.getByRole("main");
  const loads: string[] = [];
  page.on("request", (r) => void (r.resourceType() === "document" && loads.push(new URL(r.url()).pathname)));
  let wake = () => {};
  let asleep = Promise.resolve();
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await asleep;
    await route.continue();
  });
  const openAsleep = async () => {
    asleep = new Promise<void>((done) => (wake = done));
    // The server draws all of it: the case, the question and its button.
    await page.goto("/try", { waitUntil: "commit" });
    await expect(main.getByRole("button", { name: "Remove Coastline motion to dismiss.pdf" })).toBeVisible();
    await expect(box(page)).toHaveValue(/^Read this motion to dismiss/);
  };

  await openAsleep();
  await main.getByRole("button", { name: "Review file", exact: true }).click();
  wake();
  await page.waitForURL(/\/try\/chats\//);
  await expect(main.getByText("6 sources checked")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Read this motion/ })).toHaveCount(1);
  expect(loads).toEqual(["/try"]);

  await openAsleep();
  await main.getByRole("button", { name: "Check the citations in our opposition brief" }).click();
  await expect(box(page)).toHaveValue(/^Read this motion to dismiss/);
  wake();
  await expect(main.getByRole("button", { name: "Check citations", exact: true })).toBeVisible();
  await expect(box(page)).toHaveText("Check the citations in our Opposition brief");
  await expect(page).toHaveURL(/\/try$/);
  await context.close();
});

test("each example does what its button says, and nothing is sent", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const calls = sent(page);
  const main = page.getByRole("main");
  // The list holds the sentences under the heading in front. The plus turns it to another heading's.
  const example = async (words: RegExp, button: string, under?: { heading: string; thing: RegExp }) => {
    await open(page);
    if (under) {
      await main.getByRole("button", { name: "Add to your message, or choose what Spector does" }).click();
      await page.getByRole("group", { name: under.heading }).getByRole("menuitem", { name: under.thing }).click();
    }
    await main.getByRole("button", { name: words }).click();
    await main.getByRole("button", { name: button, exact: true }).click();
  };

  await example(/Check the citations in our opposition brief/, "Check citations");
  await expect(main.getByText("There’s no case by this name there.")).toBeVisible();
  await expect(main.getByText("The quote isn’t word for word.")).toBeVisible();
  await expect(main.getByText("The case, the page and the quote all match.")).toBeVisible();
  await expectAccessible(page);

  await example(/Email Kai Lindqvist about the term sheet/, "Write email", { heading: "Write", thing: /^Message/ });
  await expect(main.getByText("Subject: What the Fathom term sheet says")).toBeVisible();
  await expectAccessible(page);

  await example(/Check for conflicts with Harbor Point Properties/, "Check conflicts");
  await expect(main.getByText("2 possible conflicts")).toBeVisible();
  await expectAccessible(page);

  await example(/Book a call with Sam Reyes/, "Book it", { heading: "Do", thing: /^Event/ });
  await page.waitForURL(/\/try\/calendar/);
  const event = page.getByRole("dialog", { name: "Create event" });
  await expect(event.getByLabel("Title")).toHaveValue("Call with Sam Reyes");
  await expect(event.getByRole("checkbox", { name: "Sam Reyes" })).toBeChecked();
  await expectAccessible(page);

  await example(/Prepare an engagement letter for Marisol Dean/, "Prepare agreement", { heading: "Write", thing: /^Agreement/ });
  await expect(page.getByRole("dialog").getByText("Marisol Dean").first()).toBeVisible();
  await expectAccessible(page);
  expect(calls).toEqual([]);
  await context.close();
});

test("what a visitor leaves is as they left it, until they start over", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const main = page.getByRole("main");
  const rail = page.getByRole("navigation", { name: "Main" });
  await open(page);
  await write(page, "Half a sentence");
  await rail.getByRole("link", { name: "Clients" }).click();
  await page.waitForURL(/\/try\/clients$/);
  await expect(main.getByRole("heading", { level: 1, name: "Clients" })).toBeVisible();
  // Next keeps the chat's page, out of sight. It has to go on being the chat, not turn into a second copy of Clients.
  await expect(page.locator("main h1", { hasText: "Clients" })).toHaveCount(1);
  await rail.getByRole("link", { name: "New chat" }).click();
  await page.waitForURL(/\/try$/);
  await expect(box(page)).toHaveText("Half a sentence");

  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("dialog", { name: "Start the sample over?" }).getByRole("button", { name: "Start over" }).click();
  await expect(box(page)).toContainText("Read this motion to dismiss");

  // A long chat ends where its last answer ends: scrolling on doesn't take the box out of sight.
  await main.getByRole("button", { name: "Review file", exact: true }).click();
  await page.waitForURL(/\/try\/chats\//);
  for (const next of [/lot numbers, under/, /answer every point/]) {
    await main.getByRole("button", { name: next }).last().click();
    await expect(main.getByRole("button", { name: "Stop answering" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Stop answering" })).toBeHidden({ timeout: 15_000 });
  }
  const chat = (await main.boundingBox())!;
  await page.mouse.move(chat.x + chat.width / 2, chat.y + 200);
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(80);
  }
  await expect(box(page)).toBeInViewport();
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
  await main.getByRole("button", { name: "Attach a file" }).click();
  await expect(page.getByRole("dialog", { name: "Use your own documents" })).toBeVisible();
  await page.getByRole("button", { name: "Keep looking around" }).click();
  await main.getByRole("button", { name: "Remove Coastline motion to dismiss.pdf" }).click();
  await write(page, "Can my landlord raise the rent in Vermont?");
  await main.getByRole("button", { name: "Ask", exact: true }).click();
  await page.waitForURL(/\/try\/chats\//);
  await expect(main.getByText("This sample only has answers about its own documents.")).toBeVisible();
  await expectAccessible(page);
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
  // An answer's source opens over the chat there, and closes again.
  await open(small);
  await small.getByRole("main").getByRole("button", { name: "Review file", exact: true }).click();
  await expect(small.getByText("6 sources checked")).toBeVisible();
  await small.getByRole("main").getByRole("button", { name: "From the document" }).first().click();
  // The first point quotes the agreement, not the motion.
  const over = small.getByRole("dialog", { name: "Supply agreement with Coastline Freight" });
  await expect(over.locator("[data-passage]").first()).toBeVisible();
  await expectAccessible(small);
  await over.getByRole("button", { name: "Close" }).click();
  await expect(over).toBeHidden();
  await small.getByRole("button", { name: "Open menu" }).click();
  await small.getByRole("dialog").getByRole("link", { name: "Docs" }).click();
  await small.waitForURL(/\/try\/docs$/);
  await phone.close();
});
