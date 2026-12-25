import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, clientIdByName, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated, RIDGEWAY } from "./docs-support";

/*
 * Two clients made one (Clients, Task 33d), on local mode's seeded firm. The firm has a client twice: one copy has a
 * matter with an event on it, a note and a task. Dana merges it into the other from the record's Actions; the sheet
 * says what moves, and it's all there afterwards. A client the whole firm opens isn't joined to Ridgeway's walled one
 * without Dana being told who loses it, and Bellhaven, which Priya can open, isn't joined to it at all. Which rows move,
 * and who can open what, are proven in packages/db/test/merge-moves.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const run = Date.now();
const KEPT = `Harlow Freight ${run}`;
const TWICE = `Harlow Freight Lines ${run}`;
const LOOSE = `Tidewater Storage ${run}`;
const BELLHAVEN_ID = "5eed0000-0000-4000-8000-0000000c11e1";
const ids = { kept: "", twice: "", loose: "" };
let matter = { id: "", number: "" };

test.beforeAll(async () => {
  for (const [key, name] of [["kept", KEPT], ["twice", TWICE], ["loose", LOOSE]] as const) {
    await createTestClient(name);
    ids[key] = await clientIdByName(name);
  }
  matter = await addMatter(TWICE, "Dock lease dispute");
});
test.afterAll(async () => {
  for (const name of [TWICE, KEPT, LOOSE]) await deleteClientsWithDocumentsNamed(name);
});

const sheet = (page: Page) => page.getByRole("dialog", { name: "Merge clients" });

/** From a client's record: Actions, Merge…, then the other client by name. */
async function startMerge(page: Page, id: string, other: string) {
  await page.goto(`/clients/${id}`);
  const actions = page.getByRole("button", { name: "Actions", exact: true });
  await expectHydrated(actions);
  await actions.click();
  await page.getByRole("menuitem", { name: "Merge…" }).click();
  const picker = page.getByRole("dialog", { name: /^Merge .* with…$/ });
  await picker.getByRole("textbox", { name: "Search clients" }).fill(other);
  await picker.getByRole("button", { name: other }).click();
  await expect(sheet(page).getByRole("heading", { name: "What happens" })).toBeVisible();
}

async function addTask(page: Page, id: string, title: string, to: string) {
  await page.goto(`/clients/${id}`);
  const task = page.getByRole("button", { name: "Task", exact: true });
  await expectHydrated(task);
  await task.click();
  const form = page.getByRole("dialog", { name: "Create task" });
  await form.getByRole("textbox", { name: "Title" }).fill(title);
  await form.getByRole("combobox", { name: "Assigned to" }).click();
  await page.getByRole("option", { name: to }).click();
  await form.getByRole("button", { name: "Create task" }).click();
  await expect(form).toHaveCount(0);
}

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("everything on the copy moves to the client that's kept", async ({ page }) => {
    await page.goto(`/calendar/event/new?matter=${matter.id}`);
    const title = page.getByLabel("Title");
    await expectHydrated(title);
    await title.fill("Walk the dock with the surveyor");
    await page.getByLabel("Start date").fill("2027-04-14");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).not.toHaveURL(/event\/new/);
    await addTask(page, ids.twice, "Ask for the 2019 lease", "Dana Okafor");
    await page.getByRole("button", { name: "Note", exact: true }).click();
    const note = page.getByRole("dialog", { name: "Note" }).getByRole("textbox", { name: "Note" });
    await note.fill("They trade as Harlow Lines at the port.");
    await note.press("ControlOrMeta+Enter");
    await expect(page.getByText("Note created")).toBeVisible();

    await startMerge(page, ids.kept, TWICE);
    await expect(sheet(page)).toContainText(`Moves to ${KEPT}: 1 matter, 1 note, call or meeting, 1 calendar event and 1 task.`);
    await expect(sheet(page)).not.toContainText("Some people at the firm");
    await expectAccessible(page);
    await shot(page, "merge-1-sheet");
    await sheet(page).getByRole("button", { name: "Merge", exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);

    // All of it, on the kept client's record.
    await expect(page.getByText("They trade as Harlow Lines at the port.").first()).toBeVisible();
    await expect(page.getByText("Ask for the 2019 lease").first()).toBeVisible();
    await expect(page.getByText(matter.number).first()).toBeVisible();
    await page.getByRole("tab", { name: "Events" }).click();
    await expect(page.locator("[data-record-events]")).toContainText("Walk the dock with the surveyor");
    await shot(page, "merge-2-kept");
    // And the copy's link says where it went.
    await page.goto(`/clients/${ids.twice}`);
    await expect(page.getByRole("link", { name: KEPT }).first()).toBeVisible();
  });

  test("the sheet names who won't be able to open the client, and their work on it", async ({ page }) => {
    await addTask(page, ids.loose, "Send the storage rates", "Priya Natarajan");
    await startMerge(page, ids.loose, RIDGEWAY);
    // Ridgeway's matter is walled to Dana and Sam; Priya opens the other today.
    await expect(sheet(page)).toContainText("Priya Natarajan won't be able to open the merged client, or what they have on it, unless they're on one of its matters.");
    await expect(sheet(page)).toContainText("That takes open tasks, promises, deadlines or events out of their lists: 1 for Priya Natarajan.");
    await expect(sheet(page)).toContainText("On matters of their own, this client and its people won't be named as parties any more");
    await expect(sheet(page).getByRole("button", { name: "Merge", exact: true })).toBeEnabled();
    await expectAccessible(page);
    await shot(page, "merge-3-closes");
    await page.setViewportSize({ width: 390, height: 844 });
    await sheet(page).getByText("won't be able to open").scrollIntoViewIfNeeded();
    await shot(page, "merge-4-closes-phone");
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("a client some of the firm is kept out of isn't joined to one they can open", async ({ page }) => {
    await startMerge(page, BELLHAVEN_ID, RIDGEWAY);
    await expect(sheet(page)).toContainText("Some people at the firm are kept out of one of these clients. Merged, its notes, events and messages would open to them, so these two stay apart.");
    await expect(sheet(page).getByRole("button", { name: "Merge", exact: true })).toBeDisabled();
    await sheet(page).getByRole("button", { name: "Keep this one" }).click();
    await expect(sheet(page).getByRole("button", { name: "Merge", exact: true })).toBeDisabled();
    await shot(page, "merge-5-apart");
  });
});
