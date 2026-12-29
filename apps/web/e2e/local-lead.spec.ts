import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Whoever leads a matter can open it, on local mode's seeded firm. Dana makes Sam the lead attorney of a matter kept to
 * its team; Sam joins the team, and opens it. A walled matter says to add them to the team first. Assign lead leaves
 * the walled one out by name, and Undo takes back the places it gave. Taken off the team, the lead can't open the
 * matter, and its page says so, with a way to add them back. Every path is in packages/db/test/lead-on-the-team.test.ts.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);
test.use({ storageState: AUTH_STATE.dana });

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const run = Date.now();
const CLIENT = `Quillfeather Shipwrights ${run}`;
let lease = "";
let survey = "";

test.beforeAll(async () => {
  await createTestClient(CLIENT);
  lease = (await addMatter(CLIENT, `Slipway lease ${run}`)).id;
  survey = (await addMatter(CLIENT, `Hull survey ${run}`)).id;
});
test.afterAll(async () => {
  await deleteClientsWithDocumentsNamed(CLIENT);
});

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
/** The lead attorney among a matter's properties (its overview names them too): the term, then what's under it. */
const lead = (page: Page) => page.getByRole("region", { name: "About this matter" }).locator("dt", { hasText: /^Lead attorney$/ }).locator("xpath=..");

async function chooseLead(page: Page, matter: string, name: string) {
  await page.goto(`/matters/${matter}`);
  const edit = page.getByRole("button", { name: "Edit Lead attorney" });
  await expectHydrated(edit);
  await edit.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name }).click();
}

/** Who can open a matter, saved on its file's page. */
async function setAccess(page: Page, matter: string, access: "Team only" | "Walled") {
  await page.goto(`/matters/${matter}/file`);
  const save = page.getByRole("button", { name: "Save access" });
  await expectHydrated(save);
  const option = page.getByRole("radio", { name: access });
  await option.check();
  await save.click();
  await expect(async () => {
    await page.reload();
    await expect(option).toBeChecked({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

/** The run's two matters, selected on the index. */
async function selectBoth(page: Page) {
  await page.goto(`/matters?q=${run}`);
  const all = page.getByRole("table", { name: "Matters" }).getByRole("checkbox", { name: "Select all on this page" });
  await expectHydrated(all);
  await all.click();
  await expect(page.getByRole("toolbar", { name: "Selected matters" }).getByText("2 selected")).toBeVisible();
}

async function assign(page: Page, name: string) {
  await page.getByRole("toolbar", { name: "Selected matters" }).getByRole("button", { name: "Assign lead" }).click();
  await page.getByRole("menuitem", { name }).click();
}

async function samOpens(browser: import("@playwright/test").Browser, matter: string, can: boolean) {
  const context = await browser.newContext({ storageState: AUTH_STATE.sam });
  try {
    const page = await context.newPage();
    await page.goto(`/matters/${matter}`);
    await expect(page.getByRole("heading", { name: can ? new RegExp(String(run)) : "This matter isn't available" }).first()).toBeVisible();
  } finally {
    await context.close();
  }
}

test("a new lead attorney joins the team and opens the matter", async ({ page, browser }) => {
  await samOpens(browser, lease, false);
  await chooseLead(page, lease, "Sam Reyes");
  await expect(toasts(page).getByText("Sam Reyes joined the matter's team as a lead")).toBeVisible();
  await expect(lead(page)).toContainText("Sam Reyes");
  await expectAccessible(page);
  await shot(page, "lead-1-joined");
  await samOpens(browser, lease, true);
});

test("a walled matter asks for its team first, and Assign lead leaves it out by name", async ({ page, browser }) => {
  await setAccess(page, survey, "Walled");
  await chooseLead(page, survey, "Sam Reyes");
  await expect(lead(page).getByRole("alert")).toContainText("Only this matter's team can open it. Add them to the team first.");
  await expectAccessible(page);
  await shot(page, "lead-5-walled");

  await selectBoth(page);
  await assign(page, "Sam Reyes");
  // The lease is Sam's already; the walled one says why it isn't.
  await expect(toasts(page)).toContainText(`Hull survey ${run}`);
  await expect(page.getByRole("toolbar", { name: "Selected matters" }).getByText("1 selected")).toBeVisible();
  await shot(page, "lead-6-left-out");
  await samOpens(browser, survey, false);
  await setAccess(page, survey, "Team only");
});

test("Assign lead says whose team they joined, and Undo takes the place back", async ({ page, browser }) => {
  await selectBoth(page);
  await assign(page, "Sam Reyes");
  await expect(toasts(page).getByText("Assigned 2 matters to Sam Reyes. Sam Reyes joined the team on 1 of them")).toBeVisible();
  await shot(page, "lead-2-assigned");
  await toasts(page).getByRole("button", { name: "Undo" }).click();
  await expect(toasts(page).getByText("Assignment undone")).toBeVisible();
  await samOpens(browser, survey, false);
  await samOpens(browser, lease, true);
});

test("a lead who's taken off the team is said to be shut out, and is added back from there", async ({ page, browser }) => {
  await page.goto(`/matters/${lease}/file`);
  const remove = page.getByRole("button", { name: "Remove Sam Reyes from the team" });
  await expectHydrated(remove);
  await remove.click();
  await expect(remove).toHaveCount(0);
  await samOpens(browser, lease, false);

  await page.goto(`/matters/${lease}`);
  await expect(lead(page)).toContainText("Can't open this matter.");
  const add = lead(page).getByRole("button", { name: "Add to the team" });
  await expectHydrated(add);
  await expectAccessible(page);
  await shot(page, "lead-3-shut-out");
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(toasts(page).getByText("Sam Reyes joined the matter's team as a lead")).toBeVisible();
  await expect(lead(page)).not.toContainText("Can't open this matter.");
  await expect(lead(page).getByRole("button", { name: "Edit Lead attorney" })).toBeFocused();
  await samOpens(browser, lease, true);
});

test("Create matter says that a lead who isn't you joins its team", async ({ page }) => {
  await page.goto("/matters");
  const create = page.getByRole("button", { name: "Create matter" }).first();
  await expectHydrated(create);
  await create.click();
  const sheet = page.getByRole("dialog", { name: "Create matter" });
  const box = sheet.getByRole("combobox", { name: "Lead", exact: true });
  await box.click();
  await page.getByRole("option", { name: "Sam Reyes" }).click();
  await expect(box).toHaveAccessibleDescription("They join the matter's team as a lead.");
  await expectAccessible(page);
  await shot(page, "lead-4-create");
  await box.click();
  await page.getByRole("option", { name: /Dana Okafor/ }).click();
  await expect(sheet.getByText("They join the matter's team")).toHaveCount(0);
});
