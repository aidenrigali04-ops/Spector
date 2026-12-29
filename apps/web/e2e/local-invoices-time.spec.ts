import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, LEASE, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * Time, expenses and rates (M5, Slice 2a), as local mode's seeded firm uses them.
 *
 *   Dana (owner)       types time in quick entry (and picks the matter when the words fit two), corrects an entry,
 *                      runs the timer from the top bar, records an expense with its receipt, schedules a rate,
 *                      then bills the matter's unbilled work on a draft: the work shows as on the draft and is
 *                      locked, and deleting the draft frees it
 *   Priya (paralegal)  opens Invoices onto her Time, with Time and Expenses only; what she records shows there
 *
 * The spec leaves no invoice behind, so the invoices spec's counts hold whichever runs first.
 */

const NARRATIVE = "Time spec: reviewed the expert report";
const LEASE_NOTE = "Time spec: notes on the renewal option";
const HER_NOTE = "Time spec: assembled the exhibits";
const TIMER_NOTE = "Time spec: timer on the dispute";
const EXPENSE = "Time spec: deposition transcript";
const DISPUTE = `${BELLHAVEN} · ${CONTRACT.name}`;

const quick = (page: Page) => page.getByRole("textbox", { name: /^Quick entry, for / });
const entry = (page: Page, text: string) => page.getByRole("button", { name: new RegExp(text) });
const toast = (page: Page, text: string | RegExp) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();

test.describe.configure({ mode: "serial" });

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("quick entry reads the time and the matter as typed, asks when the words fit two, and an entry can be corrected", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices/time");
    await expectHydrated(quick(page));
    await expect(page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Time" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Rates" })).toBeVisible();

    await quick(page).fill(`1.5 contract ${NARRATIVE}`);
    await expect(page.locator("#quick-entry-read")).toContainText(`1.5 h · ${CONTRACT.label} · ${NARRATIVE}`);
    await quick(page).press("Enter");
    await toast(page, `Recorded 1.5 h on ${CONTRACT.label}`);
    await expect(quick(page)).toHaveValue("");
    // Dana's standard rate is $650 an hour.
    await expect(entry(page, NARRATIVE)).toContainText("$975.00");
    await expect(page.getByRole("table", { name: "Timesheet" })).toContainText(CONTRACT.label);

    // "bellhaven" is the client of two matters: the entry waits for a pick.
    await quick(page).fill(`0.5 bellhaven ${LEASE_NOTE}`);
    await expect(page.locator("#quick-entry-read")).toContainText("Which matter?");
    await quick(page).press("Enter");
    await expect(page.locator("#quick-entry-read")).toContainText("more than one matter");
    await page.getByRole("group", { name: "Matters those words fit" }).getByRole("button", { name: LEASE.label }).click();
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await toast(page, `Recorded 0.5 h on ${LEASE.label}`);
    await expect(entry(page, LEASE_NOTE)).toContainText(LEASE.label);
    await expectAccessible(page);

    await entry(page, NARRATIVE).click();
    const sheet = page.getByRole("dialog", { name: "Time entry" });
    await expect(sheet.getByRole("textbox", { name: "Time" })).toHaveValue("1.5");
    await sheet.getByRole("textbox", { name: "Time" }).fill("2");
    await sheet.getByRole("button", { name: "Save" }).click();
    await toast(page, "Entry saved");
    await expect(entry(page, NARRATIVE)).toContainText("$1,300.00");
  });

  test("the timer runs in the top bar, pauses and resumes, and stops into an entry", async ({ page }) => {
    await page.goto("/invoices/time");
    const start = page.getByRole("button", { name: "Timer", exact: true });
    await expectHydrated(start);
    await start.click();
    const panel = page.getByRole("dialog", { name: "Timer" });
    await panel.getByRole("combobox", { name: "Matter" }).selectOption({ label: CONTRACT.label });
    await panel.getByRole("textbox", { name: "What you're doing" }).fill(TIMER_NOTE);
    await panel.getByRole("button", { name: "Start" }).click();
    await toast(page, "Timer started");
    const running = page.getByRole("button", { name: new RegExp(`^Timer, running: \\d+:\\d\\d on ${CONTRACT.label}`) });
    await expect(running).toBeVisible();

    // It is kept in the database: a reload finds it still running.
    await page.reload();
    await expect(running).toBeVisible();
    await running.click();
    await page.getByRole("dialog", { name: "Timer" }).getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: /^Timer, paused: / })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("dialog", { name: "Timer" }).getByRole("button", { name: "Resume" }).click();
    await expect(running).toBeVisible();
    await page.getByRole("dialog", { name: "Timer" }).getByRole("button", { name: "Stop and save" }).click();
    await toast(page, `Saved 1 min on ${CONTRACT.label}`);
    await expect(page.getByRole("button", { name: "Timer", exact: true })).toBeVisible();
    await expect(entry(page, TIMER_NOTE)).toBeVisible();
  });

  test("an expense is recorded with its receipt, which opens for whoever can read it", async ({ page }) => {
    await page.goto("/invoices/expenses");
    const add = page.getByRole("button", { name: "New expense" });
    await expectHydrated(add);
    await add.click();
    const sheet = page.getByRole("dialog", { name: "New expense" });
    await sheet.getByRole("combobox", { name: "Matter" }).selectOption({ label: `${CONTRACT.label} (${BELLHAVEN})` });
    await sheet.getByRole("combobox", { name: "Type" }).selectOption({ label: "Court reporter" });
    await sheet.getByRole("textbox", { name: "Description" }).fill(EXPENSE);
    await sheet.getByRole("textbox", { name: "Quantity" }).fill("2");
    await sheet.getByRole("textbox", { name: "Cost each" }).fill("187.50");
    await expect(sheet).toContainText("$375.00");
    // As big as a scan is: more than a server action takes.
    await sheet.getByLabel("Receipt").setInputFiles({ name: "transcript.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n% Time spec receipt\n"), Buffer.alloc(3_000_000, "% scan\n")]) });
    await sheet.getByRole("button", { name: "Record expense" }).click();
    await toast(page, "Recorded $375.00");

    const row = page.getByRole("table", { name: "Expenses" }).locator("tr", { hasText: EXPENSE });
    await expect(row).toContainText("$375.00");
    await expect(row).toContainText("Unbilled");
    const receipt = row.getByRole("link", { name: `Receipt for ${EXPENSE}` });
    const href = await receipt.getAttribute("href");
    expect(href).toMatch(/^\/invoices\/expenses\/[0-9a-f-]{36}\/receipt$/);
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/pdf");
    expect((await res.body()).toString()).toContain("Time spec receipt");
    await expectAccessible(page);
  });

  test("a rate set ahead shows as upcoming beside the one in force", async ({ page }) => {
    await page.goto("/invoices/rates");
    const priya = page.getByRole("region", { name: "Priya Natarajan" });
    await expect(priya).toContainText("$175.00/h");
    await expect(priya).toContainText("In force");
    const set = priya.getByRole("button", { name: "Rate", exact: true });
    await expectHydrated(set);
    await set.click();
    const sheet = page.getByRole("dialog", { name: "Set a rate" });
    await expect(sheet.getByRole("combobox", { name: "Timekeeper" })).toHaveValue(/[0-9a-f-]{36}/);
    await sheet.getByRole("textbox", { name: "Rate per hour" }).fill("190");
    const from = sheet.getByLabel("From");
    const today = await from.inputValue();
    const ahead = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
    await from.fill(ahead);
    await sheet.getByRole("button", { name: "Set rate" }).click();
    await toast(page, /^Rate set: \$190\.00\/h/);
    await expect(priya).toContainText("$190.00/h");
    await expect(priya).toContainText("Upcoming");
    await expect(priya).toContainText("$175.00/h");
    await expectAccessible(page);

    // Put it back, so the firm's rates are as seeded.
    await priya.getByRole("button", { name: /^Delete the standard rate from / }).first().click();
    await page.getByRole("dialog", { name: "Delete this rate?" }).getByRole("button", { name: "Delete rate" }).click();
    await toast(page, "Rate deleted");
    await expect(priya).not.toContainText("$190.00/h");
  });

  test("a draft bills the matter's unbilled work, which is then locked, and deleting the draft frees it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // The matter's page starts an invoice on it.
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    const create = page.getByRole("group", { name: "Quick actions" }).getByRole("link", { name: "Invoice", exact: true });
    await expectHydrated(create);
    await create.click();
    await expect(page).toHaveURL(/\/invoices\/new\?matter=/);
    await expect(page.getByRole("combobox", { name: "Matter" })).toContainText(DISPUTE);
    const startDraft = page.getByRole("button", { name: "Start draft" });
    await expectHydrated(startDraft);
    await startDraft.click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    const draftUrl = page.url().replace(/\/edit$/, "");

    const addWork = page.getByRole("button", { name: /^Add unbilled work \(\d+\)$/ });
    await expectHydrated(addWork);
    await addWork.click();
    const sheet = page.getByRole("dialog", { name: "Add unbilled work" });
    await expect(sheet.getByRole("checkbox", { name: new RegExp(NARRATIVE) })).toBeChecked();
    await expect(sheet.getByRole("checkbox", { name: new RegExp(EXPENSE) })).toBeChecked();
    // Non-billable time never goes on an invoice; no-charge time does, at $0.
    await expect(sheet.getByText("Internal training on the new e-discovery tool")).toHaveCount(0);
    await expect(sheet.getByRole("checkbox", { name: /Courtesy call to opposing counsel/ })).toBeVisible();
    // The lease note is another matter's.
    await expect(sheet.getByText(LEASE_NOTE)).toHaveCount(0);
    await expectAccessible(page);
    const adding = await sheet.getByRole("checkbox").count();
    await sheet.getByRole("button", { name: `Add ${adding} items` }).click();
    await expect(page.getByRole("textbox", { name: /^Line \d+ description$/ })).toHaveCount(adding);
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add unbilled work" })).toBeVisible();

    await page.goto("/invoices/time");
    await expect(entry(page, NARRATIVE)).toContainText("On a draft");
    await entry(page, NARRATIVE).click();
    const locked = page.getByRole("dialog", { name: "Time entry" });
    await expect(locked.getByText("On a draft invoice")).toBeVisible();
    await expect(locked.getByRole("textbox", { name: "Time" })).toBeDisabled();
    await expect(locked.getByRole("button", { name: "Save" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(locked).toHaveCount(0);
    // The keyboard goes on from the entry, and from the button, though the new entry's first field had it as it opened.
    await expect(entry(page, NARRATIVE)).toBeFocused();
    const add = page.getByRole("button", { name: /^Add time on / }).first();
    await add.click();
    const fresh = page.getByRole("dialog", { name: "New time entry" });
    await expect(fresh.getByRole("textbox", { name: "Time" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(fresh).toHaveCount(0);
    await expect(add).toBeFocused();

    await page.goto(draftUrl);
    const del = page.getByRole("button", { name: "Delete draft" });
    await expectHydrated(del);
    await del.click();
    await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
    await expect(page).toHaveURL(/\/invoices$/);
    await page.goto("/invoices/time");
    await expect(entry(page, NARRATIVE)).toContainText("Unbilled");
  });
});

test.describe("as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("a paralegal's Invoices opens on her Time, with Time and Expenses only", async ({ page }) => {
    await page.goto("/invoices");
    await expect(page).toHaveURL(/\/invoices\/time$/);
    const nav = page.getByRole("navigation", { name: "Billing" });
    await expect(nav.getByRole("link")).toHaveText(["Time", "Expenses"]);
    await expectHydrated(quick(page));
    await expect(page.getByRole("button", { name: "Timer", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Whose time" })).toHaveCount(0);
    await expectAccessible(page);
  });

  test("what she records is on her sheet", async ({ page }) => {
    await page.goto("/invoices/time");
    await expectHydrated(quick(page));
    await quick(page).fill(`0.4 lease ${HER_NOTE}`);
    await quick(page).press("Enter");
    await toast(page, `Recorded 0.4 h on ${LEASE.label}`);
    await expect(entry(page, HER_NOTE)).toContainText(LEASE.label);
    await expect(page.getByRole("table", { name: "Timesheet" })).toContainText(LEASE.label);
  });
});
