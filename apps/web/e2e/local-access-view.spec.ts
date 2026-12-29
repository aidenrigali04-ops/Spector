import { expect, test, type Browser, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * A matter shared to view, not to work on (firm setup, slice 4b), on local mode's seeded firm. Dana shares one with
 * Sam to view. Sam's notice says so; the matter and its client open with nothing to change them by, on a computer and
 * on a phone. Sam asks to work on it, Dana says yes, and Sam adds a task. While Sam writes another, Dana makes the
 * share view only again: it's refused in words, and what Sam wrote stays on the screen. Dana gives Sam's task to
 * themself, and ends the share.
 * What a viewer can't change is in packages/db/test/view-only.test.ts, table by table; the levels are in
 * viewer-level.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The server compiles Settings → Access and the matter pages on first open.
test.setTimeout(180_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const run = Date.now();
const CLIENT = `Tern Harbor Ferries ${run}`;
const MATTER = `Dock lease ${run}`;
const WHY = "Covering the dock hearing on Friday";
let matter = "";
let label = "";

test.beforeAll(async () => {
  await createTestClient(CLIENT);
  const made = await addMatter(CLIENT, MATTER);
  matter = made.id;
  label = `${made.number} · ${MATTER}`;
});
test.afterAll(async () => {
  await deleteClientsWithDocumentsNamed(CLIENT);
});

const viewing = (page: Page) => page.getByRole("region", { name: "View only" });
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
/** Dana's list of the matter's shares, on its file's page. */
const shares = (page: Page) => page.getByRole("region", { name: "Shared for a while" });

/** The member's latest notice with these words, with the rail's panel open on it. */
async function notice(page: Page, words: string) {
  await page.goto("/matters");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  const found = page.getByRole("dialog", { name: "Notifications" }).getByRole("link").filter({ hasText: words }).first();
  await expect(found).toBeVisible();
  return found;
}

/** What Sam can do with the matter, as Dana changes it on the matter's file. */
async function setLevel(page: Page, level: "Can view" | "Can work on it") {
  await page.goto(`/matters/${matter}/file`);
  const select = shares(page).getByRole("combobox", { name: "What Sam Reyes can do" });
  await expectHydrated(select);
  await select.click();
  await page.getByRole("option", { name: level }).click();
}

/** Nothing on the page changes the record: no field to edit, nothing to log, create, add, move or delete. */
async function expectNothingToChange(page: Page) {
  await expect(page.locator("#content").getByRole("button", { name: /^(Edit|Add|Create|New|Log|Task|Note|Call|Email|Move|Delete|Remove|Open matter|Close matter|Merge)\b/ })).toHaveCount(0);
}

async function as(browser: Browser, who: keyof typeof AUTH_STATE, work: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ storageState: AUTH_STATE[who] });
  try {
    await work(await context.newPage());
  } finally {
    await context.close();
  }
}

test("Dana shares the matter with Sam to view", async ({ browser }) => {
  await as(browser, "dana", async (page) => {
    await page.goto(`/matters/${matter}/file`);
    const form = page.getByRole("form", { name: "Share this matter" });
    await expectHydrated(form.getByLabel("Person", { exact: true }));
    await form.getByLabel("Person", { exact: true }).click();
    await page.getByRole("option", { name: "Sam Reyes" }).click();
    await form.getByLabel("What they can do", { exact: true }).click();
    await page.getByRole("option", { name: "Can view" }).click();
    await form.getByLabel(/^Until/).fill("2027-06-30");
    await form.scrollIntoViewIfNeeded();
    await shot(page, "view-1-sharing");
    await form.getByRole("button", { name: "Share" }).click();
    await expect(toasts(page).getByText("Shared with Sam Reyes to view.")).toBeVisible();
    await expect(shares(page).getByRole("combobox", { name: "What Sam Reyes can do" })).toHaveText("Can view");
    await expectAccessible(page);
    await shot(page, "view-2-shared");
  });
});

test("Sam opens it from the notice, and finds nothing on it or its client to change", async ({ browser }) => {
  await as(browser, "sam", async (page) => {
    const shared = await notice(page, `Dana Okafor shared ${MATTER} with you to view until June 30, 2027`);
    await shared.click();
    await expect(page).toHaveURL(new RegExp(`/matters/${matter}$`));
    await expect(viewing(page)).toContainText("You can view this matter. Ask Dana Okafor if you need to work on it.");
    await expectNothingToChange(page);
    await expectAccessible(page);
    await shot(page, "view-3-matter");
    for (const name of ["Activities", "Events", "Records", "Discovery", "Negotiations"]) {
      await page.getByRole("tab", { name }).click();
      await expect(page.getByRole("tabpanel", { name })).toBeVisible();
      await expectNothingToChange(page);
    }

    await page.locator("#content").getByRole("link", { name: CLIENT }).first().click();
    await expect(page).toHaveURL(/\/clients\//);
    await expect(viewing(page)).toContainText("You can view this client.");
    await expectNothingToChange(page);
    await expectAccessible(page);
    await shot(page, "view-4-client");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(viewing(page)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "view-5-client-phone");
    await page.goto(`/matters/${matter}`);
    await expect(viewing(page).getByRole("button", { name: "Ask to work on it" })).toBeVisible();
    await expectNothingToChange(page);
    await expectAccessible(page);
    await shot(page, "view-6-matter-phone");
  });
});

test("Sam asks to work on it", async ({ browser }) => {
  await as(browser, "sam", async (page) => {
    await page.goto(`/matters/${matter}`);
    const button = viewing(page).getByRole("button", { name: "Ask to work on it" });
    await expectHydrated(button);
    await button.click();
    const dialog = page.getByRole("dialog", { name: "Ask to work on this matter" });
    await dialog.getByLabel("Why you need it").fill(WHY);
    await expectAccessible(page);
    await shot(page, "view-7-asking");
    await dialog.getByRole("button", { name: "Send request" }).click();
    await expect(viewing(page)).toContainText("You asked to work on it.");
    await expect(button).toHaveCount(0);
  });
});

test("Dana hears, and lets them", async ({ browser }) => {
  await as(browser, "dana", async (page) => {
    const asked = await notice(page, `Sam Reyes asked to work on ${MATTER}`);
    await expect(asked).toContainText(WHY);
    await asked.click();
    await expect(page).toHaveURL(/\/settings\/access$/);
    const request = page.getByRole("listitem", { name: `Sam Reyes asks to work on ${label}` });
    await expect(request).toContainText("can view it, and asked to work on it");
    // The day their share ends, to begin from.
    await expect(request.getByLabel("Until, for Sam Reyes")).toHaveValue("2027-06-30");
    await expectAccessible(page);
    await shot(page, "view-8-request");
    const approve = request.getByRole("button", { name: "Approve" });
    await expectHydrated(approve);
    await approve.click();
    await expect(toasts(page).getByText("Approved. They can work on the matter now.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Who can see what" }).getByRole("row").filter({ hasText: "Sam Reyes" }).filter({ hasText: label })).toContainText("Can work on it");
  });
});

test("Sam works on it until Dana makes it view only: what they were writing is refused, and stays", async ({ browser }) => {
  await as(browser, "sam", async (page) => {
    await (await notice(page, `Dana Okafor let you work on ${MATTER}`)).click();
    await expect(page).toHaveURL(new RegExp(`/matters/${matter}$`));
    await expect(viewing(page)).toHaveCount(0);
    const create = async (title: string) => {
      const task = page.locator("#content").getByRole("button", { name: "Task", exact: true });
      await expectHydrated(task);
      await task.click();
      const sheet = page.getByRole("dialog", { name: "Create task" });
      await sheet.getByLabel("Title").fill(title);
      return sheet;
    };
    let sheet = await create("Pull the dock permits");
    await sheet.getByRole("button", { name: "Create task" }).click();
    await expect(sheet).toHaveCount(0);

    sheet = await create("Call the harbor master");
    await as(browser, "dana", async (dana) => {
      await setLevel(dana, "Can view");
      await expect(toasts(dana).getByText("Sam Reyes can only view it now. 1 thing is still theirs to do.")).toBeVisible();
    });
    await sheet.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText("You can view this matter, not change it.").first()).toBeVisible();
    await expect(sheet.getByLabel("Title")).toHaveValue("Call the harbor master");
    await shot(page, "view-9-refused");
    await page.goto(`/matters/${matter}`);
    await expect(viewing(page)).toBeVisible();
    await expect(page.getByText("Call the harbor master")).toHaveCount(0);
    await (await notice(page, `Dana Okafor changed your share of ${MATTER} to view only`)).click();
    await expect(viewing(page)).toBeVisible();
    // The task Sam made in time is there to read, and can't be ticked, changed or deleted.
    const overview = page.getByRole("tabpanel", { name: "Overview" });
    await expect(overview.getByText("Pull the dock permits").first()).toBeVisible();
    await expect(overview.getByRole("checkbox", { name: "Complete Pull the dock permits" })).toBeDisabled();
    await expectNothingToChange(page);
  });
});

test("Dana gives Sam's task on, and ends the share", async ({ browser }) => {
  await as(browser, "dana", async (page) => {
    await page.goto(`/matters/${matter}/file`);
    const list = shares(page);
    await expect(list).toContainText("1 open task is still theirs.");
    const give = list.getByRole("button", { name: "Give to somebody else: Sam Reyes's work" });
    await expectHydrated(give);
    await give.click();
    const dialog = page.getByRole("dialog", { name: "Still Sam Reyes's to do" });
    await expect(dialog.getByRole("list", { name: "Open tasks" })).toContainText("Pull the dock permits");
    await dialog.getByLabel("Give the tasks to").click();
    await page.getByRole("option", { name: "Dana Okafor" }).click();
    await expectAccessible(page);
    await shot(page, "view-10-still-theirs");
    await dialog.getByRole("button", { name: "Give 1 task" }).click();
    await expect(toasts(page).getByText("1 task given to Dana Okafor.")).toBeVisible();
    await expect(list).not.toContainText("still theirs");
    await list.getByRole("button", { name: "End share with Sam Reyes" }).click();
    await expect(toasts(page).getByText("Share ended.")).toBeVisible();
  });
  await as(browser, "sam", async (page) => {
    await page.goto(`/matters/${matter}`);
    await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
  });
});
