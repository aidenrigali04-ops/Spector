import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Closing a matter (O: Firm operations, slice 5), on local mode's seeded firm. Dana goes to close one of a client's two
 * matters and answers what only a person knows. Someone adds tasks before Dana presses Close, so it doesn't close; the
 * question lists every one of them, they're left open with a reason, Close is pressed twice, and it closes once. The
 * other matter stays open. Priya, a paralegal, reads the same page and can't close it. The stage track leads there too,
 * and reopening takes a reason. A matter on legal hold closes with the hold still on it, once somebody says why. What
 * each check reads is proven in packages/db/test/closing.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string, fullPage = false) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
};
const CLIENT = `Harbor Freight Lines ${Date.now()}`;
const TASK = "Send back the site photographs";
/** More than the page shows before it's asked for the rest. */
const TASKS = [TASK, ...["insurance file", "dock survey", "signed lease", "key cards", "gate codes", "final invoice"].map((what) => `Return the ${what}`)];
let closing = { id: "", number: "" };
let staying = { id: "", number: "" };
let held = { id: "", number: "" };

test.beforeAll(async () => {
  await createTestClient(CLIENT);
  closing = await addMatter(CLIENT, "Dock lease dispute", "open");
  staying = await addMatter(CLIENT, "Fleet insurance claim", "open");
  held = await addMatter(CLIENT, "Pallet damage claim", "open");
});
test.afterAll(() => deleteClientsWithDocumentsNamed(CLIENT));

const left = (page: Page) => page.getByRole("region", { name: "Left to settle" });
const settled = (page: Page) => page.getByRole("region", { name: "Settled" });
const closeButton = (page: Page) => page.getByRole("button", { name: "Close matter", exact: true });

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("closes a matter once everything on it is settled, and only that one", async ({ page, context }) => {
    await page.goto(`/matters/${closing.id}`);
    const actions = page.getByRole("button", { name: "Actions", exact: true });
    await expectHydrated(actions);
    await actions.click();
    await page.getByRole("menuitem", { name: "Close matter…" }).click();
    await expect(page.getByRole("heading", { name: "Close this matter" })).toBeVisible();
    await expect(left(page).getByRole("heading", { level: 3 })).toHaveText(["Money held for this matter", "Closing letter to the client", "The client's original documents"]);
    await expect(settled(page)).toContainText("No open tasks");
    await expect(closeButton(page)).toBeDisabled();
    await expect(page.getByText("3 things left")).toBeVisible();
    await shot(page, "o5-1-start", true);
    await expectAccessible(page);

    // The originals aren't there to return: a reason, kept with the matter. The other two are done.
    await left(page).getByRole("button", { name: /^Not needed… The client's original documents/ }).click();
    const why = page.getByRole("dialog", { name: "No originals to return" });
    await expect(why.getByRole("button", { name: "Save" })).toBeDisabled();
    await why.getByLabel("Why it isn't needed").fill("They only ever sent copies.");
    await shot(page, "o5-2-reason");
    await why.getByRole("button", { name: "Save" }).click();
    await expect(settled(page)).toContainText("No originals to return");
    await expect(settled(page)).toContainText("“They only ever sent copies.”");
    await left(page).getByRole("button", { name: /^None is held/ }).click();
    await expect(settled(page)).toContainText("No money is held");
    await left(page).getByRole("button", { name: /^It's sent/ }).click();
    await expect(page.getByText("Everything is settled.")).toBeVisible();
    await expect(left(page)).toHaveCount(0);
    await shot(page, "o5-3-settled", true);

    // Tasks arrive from another tab after this page was read.
    const other = await context.newPage();
    await other.goto(`/matters/${closing.id}`);
    await expectHydrated(other.getByRole("button", { name: "Task", exact: true }));
    for (const title of TASKS) {
      await other.getByRole("button", { name: "Task", exact: true }).click();
      const sheet = other.getByRole("dialog", { name: "Create task" });
      await sheet.getByRole("textbox", { name: "Title" }).fill(title);
      await sheet.getByRole("button", { name: "Create task" }).click();
      await expect(sheet).toHaveCount(0);
    }
    await other.close();

    await closeButton(page).click();
    await expect(page.getByText("It didn't close: something is open again. The list is up to date now.")).toBeVisible();
    await expect(left(page).getByRole("heading", { level: 3 })).toHaveText(["7 open tasks"]);
    await expect(left(page).getByRole("link")).toHaveCount(6);
    await shot(page, "o5-4-open-again", true);
    await left(page).getByRole("button", { name: "Show all 7: 7 open tasks" }).click();
    await expect(left(page).getByRole("link", { name: TASK })).toHaveAttribute("href", `/matters/${closing.id}`);
    await expect(left(page).getByRole("link")).toHaveCount(7);

    // The question lists all seven: the reason covers each of them.
    await left(page).getByRole("button", { name: /^Leave open…/ }).click();
    const leave = page.getByRole("dialog", { name: "Close with 7 open tasks?" });
    await expect(leave.getByRole("listitem")).toHaveText([...TASKS].sort().map((title) => new RegExp(`^${title} · Due `)));
    await expect(leave.getByLabel("Why that's all right")).toBeFocused();
    await leave.getByLabel("Why that's all right").fill("Their courier collects everything on Friday.");
    await shot(page, "o5-4b-leave-open");
    await expectAccessible(page);
    await leave.getByRole("button", { name: "Leave open" }).click();
    await expect(settled(page)).toContainText("7 open tasks, left open");

    await closeButton(page).dblclick();
    await expect(page.getByRole("heading", { name: "This matter is closed" })).toBeVisible();
    const how = page.getByRole("region", { name: "How it closed" });
    await expect(how).toContainText(TASK);
    await expect(how).toContainText("“Their courier collects everything on Friday.”");
    await expect(page.getByRole("region", { name: "Earlier" })).toHaveCount(0);
    await shot(page, "o5-5-closed", true);
    await expectAccessible(page);

    // The task is still there, where the checklist's link led, and so is the client's other matter, open.
    await page.goto(`/matters/${closing.id}`);
    await expect(page.getByText(TASK).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "How it closed" })).toBeVisible();
    await shot(page, "o5-6-record-closed");
    await page.goto(`/matters/${staying.id}`);
    await expect(page.getByRole("toolbar", { name: "Intake stages" })).toBeVisible();
    await expect(page.getByRole("link", { name: "How it closed" })).toHaveCount(0);
  });

  test("opens it again with a reason, from the stage track", async ({ page }) => {
    await page.goto(`/matters/${closing.id}`);
    const open = page.getByRole("button", { name: "Open", exact: true });
    await expectHydrated(open);
    await open.click();
    await expect(page).toHaveURL(`/matters/${closing.id}/closing`);
    await page.getByRole("button", { name: "Reopen matter…" }).click();
    const dialog = page.getByRole("dialog", { name: "Reopen Dock lease dispute?" });
    await dialog.getByLabel("Why it's open again").fill("The landlord filed an appeal.");
    await dialog.getByRole("button", { name: "Reopen matter" }).click();
    await expect(page.getByRole("heading", { name: "Close this matter" })).toBeVisible();
    // A new list, with every question asked again and the closing it undid kept.
    await expect(left(page).getByRole("heading", { level: 3 })).toHaveText(["7 open tasks", "Money held for this matter", "Closing letter to the client", "The client's original documents"]);
    await expect(page.getByRole("region", { name: "Earlier" })).toContainText("“The landlord filed an appeal.”");
    await shot(page, "o5-7-reopened", true);
  });
});

test.describe("as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("reads what's left, and can't close it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/matters/${closing.id}/closing`);
    await expect(left(page).getByRole("heading", { level: 3 })).toHaveText(["7 open tasks", "Money held for this matter", "Closing letter to the client", "The client's original documents"]);
    await expect(page.getByText("A lawyer on this matter closes it.")).toBeVisible();
    await expect(closeButton(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, "o5-8-priya-phone", true);
  });
});

test.describe("on legal hold", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("closes with the hold left in place, which comes off later", async ({ page }) => {
    const act = async (item: string) => {
      const actions = page.getByRole("button", { name: "Actions", exact: true });
      await expectHydrated(actions);
      await actions.click();
      await page.getByRole("menuitem", { name: item }).click();
    };
    const why = "The carrier may sue over the damaged pallets.";
    await page.goto(`/matters/${held.id}`);
    await act("Legal hold…");
    const place = page.getByRole("dialog", { name: "Place a legal hold" });
    await place.getByRole("textbox", { name: "Why" }).fill(why);
    await place.getByRole("button", { name: "Place hold" }).click();
    await expect(place).toHaveCount(0);

    await act("Close matter…");
    await expect(left(page).getByRole("heading", { level: 3 })).toHaveText(["On legal hold", "Money held for this matter", "Closing letter to the client", "The client's original documents"]);
    await expect(left(page).getByRole("link", { name: why })).toHaveAttribute("href", `/matters/${held.id}`);
    await expect(left(page)).toContainText("An owner or admin releases it, from the matter's Actions menu.");
    await shot(page, "o5-9-hold", true);
    await expectAccessible(page);
    for (const [button, done] of [["None is held", "No money is held"], ["It's sent", "The closing letter is sent"], ["They're returned", "Originals are returned"]] as const) {
      await left(page).getByRole("button", { name: new RegExp(`^${button}`) }).click();
      await expect(settled(page)).toContainText(done);
    }
    await expect(closeButton(page)).toBeDisabled();

    await left(page).getByRole("button", { name: /^Keep the hold… On legal hold/ }).click();
    const keep = page.getByRole("dialog", { name: "Close with the legal hold in place?" });
    await expect(keep.getByRole("listitem")).toContainText(why);
    await keep.getByLabel("Why that's all right").fill("Our work is done. The hold is for their claim.");
    await shot(page, "o5-9b-keep-hold");
    await expectAccessible(page);
    await keep.getByRole("button", { name: "Keep the hold", exact: true }).click();
    await expect(settled(page)).toContainText("On legal hold, left in place");
    await closeButton(page).click();
    await expect(page.getByRole("heading", { name: "This matter is closed" })).toBeVisible();
    const how = page.getByRole("region", { name: "How it closed" });
    await expect(how).toContainText("On legal hold, left in place");
    await expect(how).toContainText("“Our work is done. The hold is for their claim.”");
    await shot(page, "o5-9c-closed-on-hold", true);

    // Closed or not, it's kept until the hold is released.
    await page.goto(`/matters/${held.id}`);
    await act("Legal hold…");
    await page.getByRole("dialog", { name: "Pallet damage claim is on legal hold" }).getByRole("button", { name: "Release hold" }).click();
    const release = page.getByRole("dialog", { name: "Release the legal hold?" });
    await release.getByRole("button", { name: "Release hold" }).click();
    await expect(release).toHaveCount(0);
  });
});
