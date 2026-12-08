import { expect, test, type Locator, type Page } from "@playwright/test";
import { zonedParts, zonedTime } from "@spector/core";
import {
  addClientsWithTasks,
  addMatter,
  addTask,
  AUTH_STATE,
  createTestClient,
  deleteClientsNamed,
  deleteClientsNamedLike,
  expectAccessible,
  expectHydrated,
  memberId,
  tasksOn,
} from "./support";

/*
 * Tasks, as in HubSpot: created from a client's record, checked off in Upcoming, and worked through
 * in My tasks. Due dates are the firm's: Hale & Ortiz keeps New York's time, Northgate Law
 * Chicago's. Every client here is made for the test, and removed.
 */

const NY = "America/New_York";
const CHICAGO = "America/Chicago";

const CREATED = "Larkspur Holdings";
const CHECKED = "Millbrook Cartage";
const QUEUED = "Fenwick Tool & Die";
const ASSIGNED = "Oakhurst Florals";
const ZONED = "Pinecrest Dairy";
const EDITED = "Thornbury Glass";
const LAID_OUT = "Brambleton Press";
const WRAPPED = "Quillfield Mills";
const KEPT = "Wickham Sailcloth";
const MANY = "Bulkhead Freight";

const DAY = 86_400_000;

/** A time on the firm's clocks, `days` from today there. */
function firmTime(days: number, time: string, timeZone: string): string {
  const today = zonedParts(new Date(), timeZone).date;
  const date = new Date(Date.parse(`${today}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
  return zonedTime(date, time, timeZone);
}

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });

async function openRecord(page: Page, id: string) {
  await page.goto(`/clients/${id}`);
  await expectHydrated(page.getByRole("button", { name: "Task", exact: true }));
}

/** An option in the open select's list, by the start of its name (an option's hint follows it). */
async function choose(page: Page, field: Locator, option: string | RegExp) {
  await field.click();
  await page.getByRole("option", { name: option }).click();
}

const upcomingRow = (page: Page, title: string) => page.getByRole("region", { name: "Upcoming" }).getByRole("listitem").filter({ hasText: title });

test.describe("tasks, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    for (const name of [CREATED, CHECKED, ASSIGNED, ZONED, EDITED, LAID_OUT, WRAPPED, KEPT]) await deleteClientsNamed(name);
    await deleteClientsNamedLike(MANY);
  });

  test("a task created from the record shows in Upcoming and in My tasks", async ({ page }) => {
    const id = await createTestClient(CREATED);
    const matter = await addMatter(id, "9401.001", "Lease review");
    await openRecord(page, id);

    await page.getByRole("button", { name: "Task", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Create task" });
    const title = sheet.getByRole("textbox", { name: "Title" });
    await expect(title).toBeFocused();
    // Due starts at In 3 business days, as in HubSpot, and the task starts as yours.
    await expect(sheet.getByRole("combobox", { name: "Due" })).toHaveText("In 3 business days");
    await expect(sheet.getByRole("combobox", { name: "Assigned to" })).toHaveText("Rachel Lee");
    await expectAccessible(page);

    await title.fill("Send the signed lease to Jordan");
    await choose(page, sheet.getByRole("combobox", { name: "Due" }), /^Tomorrow/);
    await choose(page, sheet.getByRole("combobox", { name: "Reminder" }), "1 hour before");
    await choose(page, sheet.getByRole("combobox", { name: "About" }), "9401.001 Lease review");
    await sheet.getByRole("textbox", { name: "Notes" }).fill("Jordan asked for a PDF.");
    await sheet.getByRole("button", { name: "Create task" }).click();

    await expect(toasts(page).getByText("Task created")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    const row = upcomingRow(page, "Send the signed lease to Jordan");
    await expect(row).toContainText("Due tomorrow");
    await expect(row).toContainText("9401.001");

    const due = firmTime(1, "09:00", NY);
    const rachel = await memberId("rachel.lee@haleortiz.example");
    expect(await tasksOn(id)).toEqual([
      expect.objectContaining({
        title: "Send the signed lease to Jordan",
        notes: "Jordan asked for a PDF.",
        due_at: due,
        remind_at: new Date(Date.parse(due) - 3_600_000).toISOString(),
        assignee_id: rachel,
        matter_id: matter,
        completed_at: null,
      }),
    ]);

    // Every Clients page has the switcher; My tasks lists it under Tomorrow, with its client.
    await page.goto("/clients");
    const nav = page.getByRole("navigation", { name: "Clients", exact: true });
    await expect(nav.getByRole("link", { name: "Clients" })).toHaveAttribute("aria-current", "page");
    await nav.getByRole("link", { name: "My tasks" }).click();
    await expect(page).toHaveURL(/\/clients\/tasks$/);
    await expect(page.getByRole("heading", { level: 1, name: /^My tasks/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: "My tasks" })).toHaveAttribute("aria-current", "page");
    const listed = page.getByRole("region", { name: /^Tomorrow/ }).getByRole("listitem").filter({ hasText: "Send the signed lease to Jordan" });
    await expect(listed.getByRole("link", { name: CREATED })).toHaveAttribute("href", `/clients/${id}`);
    await expect(listed).toContainText("9401.001");
    // Its group says the day, so the row says only the time.
    await expect(listed.locator("time")).toHaveText("9:00 AM");
    await expectAccessible(page);
  });

  test("the record's six quick actions keep their labels apart", async ({ page }) => {
    const id = await createTestClient(LAID_OUT);
    await openRecord(page, id);
    const group = page.getByRole("group", { name: "Quick actions" });
    const items = await group.locator(":scope > *").all();
    expect(items).toHaveLength(6);
    const labels = await Promise.all(items.map(async (item) => (await item.locator("span").last().boundingBox())!));
    // Apart means a gap the eye reads as one: "Meeting" and "New chat" touching read "MeetingNew chat".
    for (let i = 1; i < labels.length; i++) expect(labels[i]!.x).toBeGreaterThanOrEqual(labels[i - 1]!.x + labels[i - 1]!.width + 6);
    const column = (await group.boundingBox())!;
    expect(labels.at(-1)!.x + labels.at(-1)!.width).toBeLessThanOrEqual(column.x + column.width);
  });

  test("an Upcoming task keeps its title on a line of its own, with when and who beneath it", async ({ page }) => {
    const id = await createTestClient(CHECKED);
    await addTask(id, { title: "Call the landlord", dueAt: firmTime(2, "09:00", NY) });
    await openRecord(page, id);
    const row = upcomingRow(page, "Call the landlord");
    const title = (await row.getByRole("button", { name: "Call the landlord" }).boundingBox())!;
    const when = (await row.getByText(/^Due /).boundingBox())!;
    const who = (await row.getByText("Rachel Lee").boundingBox())!;
    expect(when.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
    expect(Math.abs(when.x - title.x)).toBeLessThan(1);
    expect(Math.abs(who.y - when.y)).toBeLessThan(4);
  });

  test("completing a task from Upcoming checks it off and logs it on the timeline", async ({ page }) => {
    const id = await createTestClient(CHECKED);
    await addTask(id, { title: "Call the landlord", dueAt: firmTime(2, "09:00", NY) });
    await openRecord(page, id);

    const check = page.getByRole("checkbox", { name: "Complete Call the landlord" });
    await expect(check).not.toBeChecked();
    await check.click();
    // It stays in Upcoming, struck through, so a mistaken check can be taken back.
    await expect(check).toBeChecked();
    const recent = page.getByRole("tabpanel", { name: "Overview" }).getByRole("article").first();
    await expect(recent).toContainText("Task completed by Rachel Lee");
    await expect(recent).toContainText("Call the landlord");
    const rachel = await memberId("rachel.lee@haleortiz.example");
    expect((await tasksOn(id))[0]).toMatchObject({ completed_by: rachel, completed_at: expect.any(String) });

    // Unchecking it reopens the task, and the timeline forgets it.
    await check.click();
    await expect(check).not.toBeChecked();
    await expect.poll(async () => (await tasksOn(id))[0]!.completed_at).toBeNull();
    await expect(page.getByRole("tabpanel", { name: "Overview" }).getByText("Task completed by Rachel Lee")).toHaveCount(0);
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("My tasks wraps a long title rather than cutting it off", async ({ page }) => {
      const id = await createTestClient(WRAPPED);
      const long = "Send the landlord the signed estoppel certificate and the lease rider";
      await addTask(id, { title: long, dueAt: firmTime(1, "09:00", NY) });
      await page.goto("/clients/tasks");
      const title = page.getByRole("button", { name: long, exact: true });
      await expect(title).toBeVisible();
      expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    });
  });

  test("a task assigned to Marcus Ortiz isn't in Rachel's My tasks", async ({ page }) => {
    const id = await createTestClient(ASSIGNED);
    await openRecord(page, id);
    await page.getByRole("button", { name: "Task", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Create task" });
    await sheet.getByRole("textbox", { name: "Title" }).fill("Review the indemnity clause");
    await choose(page, sheet.getByRole("combobox", { name: "Assigned to" }), "Marcus Ortiz");
    await sheet.getByRole("textbox", { name: "Title" }).press("ControlOrMeta+Enter");

    await expect(toasts(page).getByText("Task created")).toBeVisible();
    await expect(upcomingRow(page, "Review the indemnity clause")).toContainText("Marcus Ortiz");
    const marcus = await memberId("marcus.ortiz@haleortiz.example");
    expect(await tasksOn(id)).toEqual([expect.objectContaining({ title: "Review the indemnity clause", assignee_id: marcus })]);

    await page.goto("/clients/tasks");
    await expect(page.getByRole("region", { name: /^Overdue/ }).getByRole("listitem").first()).toBeVisible();
    await expect(page.getByText("Review the indemnity clause")).toHaveCount(0);
  });

  test.describe("in a browser set to Los Angeles", () => {
    test.use({ timezoneId: "America/Los_Angeles" });

    test("the sheet's dates are New York's in a browser set to Los Angeles", async ({ page }) => {
      // 9:30 PM on Monday, December 7, 2026 in Los Angeles: already Tuesday in New York.
      await page.clock.setFixedTime(new Date("2026-12-08T05:30:00Z"));
      const id = await createTestClient(ZONED);
      await openRecord(page, id);

      await page.getByRole("button", { name: "Task", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Create task" });
      await sheet.getByRole("textbox", { name: "Title" }).fill("Serve the notice");
      const dueField = sheet.getByRole("combobox", { name: "Due" });
      await dueField.click();
      // New York's tomorrow is Wednesday; Los Angeles's would be Tuesday.
      await expect(page.getByRole("option", { name: /^Tomorrow/ })).toContainText("Wed, Dec 9, 9:00 AM");
      await page.getByRole("option", { name: /^Tomorrow/ }).click();
      await expect(sheet.getByText("Wed, Dec 9, 9:00 AM")).toBeVisible();
      await expect(sheet.getByText("In the firm's time: Eastern Standard Time")).toBeVisible();
      await sheet.getByRole("button", { name: "Create task" }).click();
      await expect(toasts(page).getByText("Task created")).toBeVisible();

      // A custom date and time are read on New York's clocks too.
      await page.getByRole("button", { name: "Task", exact: true }).click();
      await sheet.getByRole("textbox", { name: "Title" }).fill("File the response");
      await choose(page, dueField, /^Custom date/);
      await sheet.getByLabel("Date").fill("2026-12-10");
      await sheet.getByLabel("Time").fill("15:30");
      await sheet.getByRole("button", { name: "Create task" }).click();
      await expect(toasts(page).getByText("Task created")).toHaveCount(2);

      expect((await tasksOn(id)).map((t) => [t.title, t.due_at])).toEqual([
        ["Serve the notice", "2026-12-09T14:00:00.000Z"],
        ["File the response", "2026-12-10T20:30:00.000Z"],
      ]);
    });
  });

  test("a task's due time is changed in its sheet, and a deleted task comes back with Undo", async ({ page }) => {
    const id = await createTestClient(EDITED);
    await addTask(id, { title: "Order the title report", dueAt: firmTime(1, "09:00", NY) });
    await openRecord(page, id);

    const row = upcomingRow(page, "Order the title report");
    await row.getByRole("button", { name: "Order the title report" }).click();
    const sheet = page.getByRole("dialog", { name: "Edit task" });
    // A saved due time opens as the date and time it is.
    await expect(sheet.getByRole("combobox", { name: "Due" })).toHaveText("Custom date");
    await expect(sheet.getByLabel("Date")).toHaveValue(zonedParts(new Date(firmTime(1, "09:00", NY)), NY).date);
    await expect(sheet.getByLabel("Time")).toHaveValue("09:00");
    await sheet.getByLabel("Time").fill("14:00");
    await sheet.getByRole("button", { name: "Save task" }).click();
    await expect(toasts(page).getByText("Task saved")).toBeVisible();
    expect((await tasksOn(id))[0]!.due_at).toBe(firmTime(1, "14:00", NY));

    await row.hover();
    await row.getByRole("button", { name: "Task actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(toasts(page).getByText("Task deleted")).toBeVisible();
    await expect(row).toHaveCount(0);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Task restored")).toBeVisible();
    await expect(row).toBeVisible();
    expect((await tasksOn(id))[0]!.deleted_at).toBeNull();
  });

  test("My tasks lists open tasks on hundreds of clients, and offers each one's matters", async ({ page }) => {
    const ids = await addClientsWithTasks(MANY, 260, "rachel.lee@haleortiz.example");
    await addMatter(ids[259]!, "9260.001", "Warehouse lease");
    await page.goto("/clients/tasks");
    const last = page.getByRole("button", { name: `Review ${MANY} 260`, exact: true });
    await expectHydrated(last);
    await last.click();
    const sheet = page.getByRole("dialog", { name: "Edit task" });
    await choose(page, sheet.getByRole("combobox", { name: "About" }), "9260.001 Warehouse lease");
  });

  test("a task stays when deleting it fails, and the page says so", async ({ page }) => {
    const id = await createTestClient(KEPT);
    await addTask(id, { title: "File the annual report", dueAt: firmTime(1, "09:00", NY) });
    await openRecord(page, id);
    // The server doesn't answer, as when the connection drops.
    await page.route(
      (url) => url.pathname === `/clients/${id}`,
      (route) => (route.request().method() === "POST" && route.request().headers()["next-action"] ? route.fulfill({ status: 500, body: "" }) : route.continue()),
    );
    const row = upcomingRow(page, "File the annual report");
    await row.hover();
    await row.getByRole("button", { name: "Task actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(toasts(page).getByText("Couldn't delete the task. Try again.")).toBeVisible();
    await expect(row).toBeVisible();
    expect((await tasksOn(id))[0]!.deleted_at).toBeNull();
  });
});

test.describe("My tasks, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });
  test.afterEach(async () => {
    await deleteClientsNamed(QUEUED);
  });

  test("My tasks works through tasks one at a time", async ({ page }) => {
    await page.goto("/clients/tasks");
    await expect(page.getByText("No open tasks. Tasks assigned to you on any client show here.")).toBeVisible();

    const id = await createTestClient(QUEUED, { firm: "Northgate Law PLLC" });
    await addTask(id, { title: "Call the insurer", dueAt: firmTime(-1, "09:00", CHICAGO) });
    await addTask(id, { title: "Draft the engagement letter", dueAt: firmTime(0, "23:59", CHICAGO) });
    await addTask(id, { title: "File the annual report", dueAt: null });
    await page.reload();

    await expect(page.getByRole("heading", { level: 1, name: /^My tasks/ })).toContainText("3");
    await expect(page.getByRole("region", { name: /^Overdue/ })).toContainText("Call the insurer");
    await expect(page.getByRole("region", { name: /^Today/ })).toContainText("Draft the engagement letter");
    await expect(page.getByRole("region", { name: /^No due date/ })).toContainText("File the annual report");
    await expectAccessible(page);

    await expectHydrated(page.getByRole("button", { name: "Start" }));
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByText("Task 1 of 3")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Call the insurer" })).toBeVisible();
    // The client's preview sits beside the task.
    await expect(page.getByRole("complementary", { name: "Preview" })).toContainText(QUEUED);
    await expectAccessible(page);

    await page.getByRole("button", { name: "Complete and next" }).click();
    await expect(page.getByText("Task 2 of 3")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Draft the engagement letter" })).toBeVisible();
    await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
    await expect(page.getByText("Task 3 of 3")).toBeVisible();
    await expect(page.getByRole("heading", { name: "File the annual report" })).toBeVisible();
    await page.getByRole("button", { name: "Complete and next" }).click();

    await expect(page.getByRole("heading", { name: "All caught up." })).toBeVisible();
    const saved = Object.fromEntries((await tasksOn(id)).map((t) => [t.title, t]));
    expect(saved["Call the insurer"]!.completed_at).not.toBeNull();
    expect(saved["Draft the engagement letter"]).toMatchObject({ completed_at: null, due_at: firmTime(1, "09:00", CHICAGO) });
    expect(saved["File the annual report"]!.completed_at).not.toBeNull();

    await page.getByRole("button", { name: "Back to My tasks" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^My tasks/ })).toContainText("1");
    await expect(page.getByRole("region", { name: /^Tomorrow/ })).toContainText("Draft the engagement letter");

    // A skipped task stays open, and the end says so.
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByText("Task 1 of 1")).toBeVisible();
    await page.getByRole("button", { name: "Skip" }).click();
    await expect(page.getByRole("heading", { name: "That's the last one." })).toBeVisible();
    await expect(page.getByText("You skipped 1 task. It's still open.")).toBeVisible();

    await page.getByRole("button", { name: "Back to My tasks" }).click();
    await page.getByRole("link", { name: "Completed" }).click();
    await expect(page.getByRole("checkbox", { name: "Complete Call the insurer" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Complete File the annual report" })).toBeChecked();
  });
});
