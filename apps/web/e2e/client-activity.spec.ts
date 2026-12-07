import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  activitiesOn,
  addMatter,
  addNotes,
  addPerson,
  AUTH_STATE,
  createTestClient,
  deleteClientsNamed,
  expectAccessible,
  expectHydrated,
  memberId,
  pinnedOn,
} from "./support";

/*
 * Logging what happened with a client, as in HubSpot: a note (with @mentions and a pin), a call or a
 * meeting, from the record's quick actions or from the preview beside the list. Each opens a sheet,
 * keeps its verb from button to toast, and lands at the top of the timeline. Every client here is
 * made for the test, and removed.
 */

const NOTED = "Quayside Logistics";
const PREVIEWED = "Quillstone Partners";
const PINNED = "Redwater Bakery";
const DELETED = "Saltmarsh Co";
const DRAFTED = "Brambleton LLC";
const KEPT = "Larchmont Saddlery";

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });

async function openRecord(page: Page, id: string) {
  await page.goto(`/clients/${id}`);
  await expectHydrated(page.getByRole("button", { name: "Note", exact: true }));
}

async function openActivities(page: Page): Promise<Locator> {
  await page.getByRole("tab", { name: "Activities" }).click();
  return page.getByRole("tabpanel", { name: "Activities" });
}

/** A timeline card's ⋯ menu, by what the card says. */
const menuOf = (scope: Locator, text: string) => scope.getByRole("article").filter({ hasText: text }).getByRole("button", { name: /actions$/ });

test.describe("logging activity, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    for (const name of [NOTED, PREVIEWED, PINNED, DELETED, DRAFTED, KEPT]) await deleteClientsNamed(name);
  });

  test("a note with an @mention is created from the record and leads the timeline", async ({ page }) => {
    const id = await createTestClient(NOTED);
    const matter = await addMatter(id, "9301.001", "Warehouse lease");
    await addNotes(id, 1, "priya.shah@haleortiz.example", new Date(Date.now() - 3_600_000));
    await openRecord(page, id);

    await page.getByRole("button", { name: "Note", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Create note" });
    const note = sheet.getByRole("textbox", { name: "Note" });
    await expect(note).toBeFocused();
    await expect(note).toHaveAttribute("placeholder", "Write a note. Type @ to mention a colleague.");

    // @ lists the firm; typing narrows it, and Enter picks the highlighted colleague.
    await note.pressSequentially("Ask @mar");
    const list = page.getByRole("listbox", { name: "Mention a colleague" });
    await expect(list.getByRole("option")).toHaveText(["Marcus Ortiz"]);
    await expect(list.getByRole("option", { name: "Marcus Ortiz" })).toHaveAttribute("aria-selected", "true");
    await note.press("Enter");
    await expect(list).toHaveCount(0);
    await note.pressSequentially("to review the lease.");
    await expect(note).toHaveValue("Ask @Marcus Ortiz to review the lease.");

    await sheet.getByRole("combobox", { name: "About" }).click();
    await page.getByRole("option", { name: "9301.001 Warehouse lease" }).click();
    await note.press("ControlOrMeta+Enter");

    await expect(toasts(page).getByText("Note created")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    const recent = page.getByRole("tabpanel", { name: "Overview" }).getByRole("article").first();
    await expect(recent).toContainText("Note by Rachel Lee");
    await expect(recent).toContainText("9301.001");
    await expect(recent.locator("[data-mention]")).toHaveText("@Marcus Ortiz");

    const activities = await openActivities(page);
    await expect(activities.getByRole("article")).toHaveText([/Ask @Marcus Ortiz to review the lease\./, /Note 1 by priya\.shah/]);

    const marcus = await memberId("marcus.ortiz@haleortiz.example");
    const saved = (await activitiesOn(id)).filter((a) => a.body.startsWith("Ask"));
    expect(saved).toEqual([expect.objectContaining({ kind: "note", mentions: [marcus], matter_id: matter, deleted_at: null })]);
  });

  test("a call is logged from the preview without leaving the list", async ({ page }) => {
    const id = await createTestClient(PREVIEWED, { phone: "(212) 555-0142" });
    const nadia = await addPerson(id, "Nadia", "Ferro");
    await page.goto("/clients?q=quillstone");
    await page.getByRole("table", { name: "Clients" }).getByRole("button", { name: `Preview ${PREVIEWED}` }).click();
    const preview = page.getByRole("complementary", { name: "Preview" });
    const logCall = preview.getByRole("button", { name: "Log call" });
    await expectHydrated(logCall);
    await logCall.click();

    const sheet = page.getByRole("dialog", { name: "Log call" });
    // The lawyer dials from here, then logs the call in the same place.
    await expect(sheet.getByRole("link", { name: "Call (212) 555-0142" })).toHaveAttribute("href", "tel:2125550142");
    await sheet.getByRole("combobox", { name: "Person" }).click();
    await page.getByRole("option", { name: "Nadia Ferro" }).click();
    await sheet.getByRole("radio", { name: "Inbound" }).click();
    await sheet.getByRole("combobox", { name: "Outcome" }).click();
    await page.getByRole("option", { name: "Left voicemail" }).click();
    await sheet.getByRole("spinbutton", { name: "Duration in minutes" }).fill("5");
    await sheet.getByRole("textbox", { name: "Notes" }).fill("Returned her call about the renewal.");
    await sheet.getByRole("button", { name: "Log call" }).click();

    await expect(toasts(page).getByText("Call logged")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    const latest = preview.getByRole("region", { name: "Recent activity" }).getByRole("article").first();
    // It names who the call was with: the client's timeline has calls with all of its people.
    await expect(latest).toContainText("Call with Nadia Ferro by Rachel Lee");
    await expect(latest).toContainText("Inbound, left a voicemail, 5 minutes");
    await expect(latest).toContainText("Returned her call about the renewal.");
    await expect(page).toHaveURL(/\/clients\?q=quillstone$/);

    expect(await activitiesOn(id)).toEqual([
      expect.objectContaining({ kind: "call", person_id: nadia, direction: "inbound", outcome: "left_voicemail", duration_minutes: 5, matter_id: null }),
    ]);
  });

  test("pinning a note puts it on top, and pinning another replaces it", async ({ page }) => {
    const id = await createTestClient(PINNED);
    await addNotes(id, 2, "marcus.ortiz@haleortiz.example", new Date(Date.now() - 60_000));
    await openRecord(page, id);
    const activities = await openActivities(page);
    const cards = activities.getByRole("article");
    await expect(cards).toHaveText([/Note 1 by marcus/, /Note 2 by marcus/]);

    // Marcus wrote these: Rachel can pin them, but only Marcus can edit or delete them.
    await menuOf(activities, "Note 2").click();
    await expect(page.getByRole("menuitem")).toHaveText(["Pin to top"]);
    await page.getByRole("menuitem", { name: "Pin to top" }).click();
    await expect(toasts(page).getByText("Note pinned")).toBeVisible();
    await expect(activities.getByRole("heading", { level: 3 }).first()).toHaveText("Pinned");
    await expect(cards).toHaveText([/Note 2 by marcus/, /Note 1 by marcus/]);
    await expect(cards.first()).toContainText("Pinned");

    await menuOf(activities, "Note 1").click();
    await page.getByRole("menuitem", { name: "Pin to top" }).click();
    await expect(cards).toHaveText([/Note 1 by marcus/, /Note 2 by marcus/]);
    await expect(cards.first()).toContainText("Pinned");
    await expect(cards.nth(1)).not.toContainText("Pinned");

    await menuOf(activities, "Note 1").click();
    await page.getByRole("menuitem", { name: "Unpin" }).click();
    await expect(toasts(page).getByText("Note unpinned")).toBeVisible();
    await expect(activities.getByRole("heading", { name: "Pinned" })).toHaveCount(0);
    await expect.poll(() => pinnedOn(id)).toBeNull();
  });

  test("deleting a note shows Undo for 5 seconds, and Undo brings it back", async ({ page }) => {
    const id = await createTestClient(DELETED);
    await addNotes(id, 2, "rachel.lee@haleortiz.example", new Date(Date.now() - 60_000));
    await openRecord(page, id);
    const activities = await openActivities(page);
    const cards = activities.getByRole("article");
    await expect(cards).toHaveText([/Note 1 by rachel/, /Note 2 by rachel/]);
    const undo = page.getByRole("button", { name: "Undo" });

    await menuOf(activities, "Note 1").click();
    await expect(page.getByRole("menuitem")).toHaveText(["Pin to top", "Edit", "Delete"]);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(toasts(page).getByText("Note deleted")).toBeVisible();
    await expect(cards).toHaveText([/Note 2 by rachel/]);
    await undo.click();
    await expect(toasts(page).getByText("Note restored")).toBeVisible();
    await expect(cards).toHaveText([/Note 1 by rachel/, /Note 2 by rachel/]);

    // Z undoes too, as long as the keyboard isn't in a text field.
    await menuOf(activities, "Note 1").click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(undo).toBeVisible();
    await page.keyboard.press("z");
    await expect(undo).toHaveCount(0);
    await expect(cards).toHaveText([/Note 1 by rachel/, /Note 2 by rachel/]);

    // Left alone, Undo goes after 5 seconds and the note stays deleted.
    await menuOf(activities, "Note 1").click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(undo).toBeVisible();
    const shown = Date.now();
    await expect(undo).toHaveCount(0, { timeout: 8_000 });
    expect(Date.now() - shown).toBeGreaterThan(4_000);
    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Note", exact: true }));
    await expect((await openActivities(page)).getByRole("article")).toHaveText([/Note 2 by rachel/]);
    const kept = (await activitiesOn(id)).map((a) => [a.body, a.deleted_at === null]).sort();
    expect(kept).toEqual([
      ["Note 1 by rachel.lee", false],
      ["Note 2 by rachel.lee", true],
    ]);
  });

  test("a note stays as it was when deleting, pinning or unpinning it fails, and the page says so", async ({ page }) => {
    const id = await createTestClient(KEPT);
    await addNotes(id, 2, "rachel.lee@haleortiz.example", new Date(Date.now() - 60_000));
    await openRecord(page, id);
    const activities = await openActivities(page);
    const cards = activities.getByRole("article");
    await menuOf(activities, "Note 2").click();
    await page.getByRole("menuitem", { name: "Pin to top" }).click();
    await expect(toasts(page).getByText("Note pinned")).toBeVisible();
    await expect(cards).toHaveText([/Note 2 by rachel/, /Note 1 by rachel/]);

    // From here the server doesn't answer, as when the connection drops.
    await page.route(
      (url) => url.pathname === `/clients/${id}`,
      (route) => (route.request().method() === "POST" && route.request().headers()["next-action"] ? route.fulfill({ status: 500, body: "" }) : route.continue()),
    );
    await menuOf(activities, "Note 1").click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(toasts(page).getByText("Couldn't delete the note. Try again.")).toBeVisible();
    await expect(cards).toHaveText([/Note 2 by rachel/, /Note 1 by rachel/]);

    await menuOf(activities, "Note 1").click();
    await page.getByRole("menuitem", { name: "Pin to top" }).click();
    await expect(toasts(page).getByText("Couldn't pin the note. Try again.")).toBeVisible();

    await menuOf(activities, "Note 2").click();
    await page.getByRole("menuitem", { name: "Unpin" }).click();
    await expect(toasts(page).getByText("Couldn't unpin the note. Try again.")).toBeVisible();
    await expect(cards).toHaveText([/Note 2 by rachel/, /Note 1 by rachel/]);
    await expect(cards.first()).toContainText("Pinned");
    expect((await activitiesOn(id)).map((a) => a.deleted_at)).toEqual([null, null]);
  });

  test("Esc closes a sheet without saving, and the sheets pass axe", async ({ page }) => {
    const id = await createTestClient(DRAFTED, { phone: "(212) 555-0142" });
    await openRecord(page, id);

    const noteButton = page.getByRole("button", { name: "Note", exact: true });
    await noteButton.click();
    const sheet = page.getByRole("dialog", { name: "Create note" });
    const note = sheet.getByRole("textbox", { name: "Note" });
    await note.pressSequentially("Draft for @");
    // Everyone in the firm but you, by name.
    const list = page.getByRole("listbox", { name: "Mention a colleague" });
    await expect(list.getByRole("option")).toHaveText(["Daniel Kim", "Marcus Ortiz", "Priya Shah", "Sofia Alvarez"]);
    await expectAccessible(page);

    // The first Esc closes the list, the second the sheet; the draft waits for the next note.
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(noteButton).toBeFocused();
    await noteButton.click();
    await expect(note).toHaveValue("Draft for @");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Call", exact: true }).click();
    const call = page.getByRole("dialog", { name: "Log call" });
    await expect(call.getByRole("link", { name: "Call (212) 555-0142" })).toBeVisible();
    // When's date reads in full beside its time: the date field takes the room the time doesn't.
    const date = (await call.getByLabel("Date").boundingBox())!;
    const time = (await call.getByLabel("Time").boundingBox())!;
    expect(date.width).toBeGreaterThan(time.width);
    expect(time.width).toBeGreaterThanOrEqual(120);
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(call).toHaveCount(0);

    await page.getByRole("button", { name: "Meeting", exact: true }).click();
    const meeting = page.getByRole("dialog", { name: "Log meeting" });
    await expect(meeting.getByRole("textbox", { name: "Title" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(meeting).toHaveCount(0);

    expect(await activitiesOn(id)).toEqual([]);
  });
});
