import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  addIntakeMatter,
  addPartyOrganization,
  asMember,
  AUTH_STATE,
  auditEventsFor,
  clientIdByName,
  createTestClient,
  deleteClientsNamed,
  expectAccessible,
  expectHydrated,
  makeReadyToOpen,
  matterIdByNumber,
  matterRow,
  sendConflictsBack,
  setStageRequired,
  stageId,
} from "./support";

/*
 * A matter's record, as HubSpot's deal record: who it's for and its properties on the left, its stage
 * and what happened on it in the middle, its client and parties at the right. Moving it between
 * stages is the database's to allow: Open waits for cleared conflicts and a signed engagement, and a
 * stage that needs a property asks for it. Acme's Vendor NDA is seeded; every other matter is made
 * for the test, on a client no seed uses.
 */

const CLIENT = "Brackenfold Ironmongers";
const FORMER = "Zephyrine Quollworth";
const ELSEWHERE = "Glenmoor Saddlery";

const actions = (page: Page) => page.getByRole("button", { name: "Actions", exact: true });
const card = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
/** A property's value: the dd beside its label. */
const field = (scope: Locator, label: string) => scope.locator(`dt:text-is("${label}") + dd`);
const intake = (page: Page) => page.getByRole("toolbar", { name: "Intake stages" });
const stage = (track: Locator, name: string) => track.getByRole("button", { name, exact: true });

async function openMatter(page: Page, id: string) {
  await page.goto(`/matters/${id}`);
  await expectHydrated(actions(page));
}

test.describe("a matter's record, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    for (const name of [CLIENT, FORMER, ELSEWHERE]) await deleteClientsNamed(name);
  });

  test("a client's matter opens its record, with its properties and its stage", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const acme = await clientIdByName("Acme Corp");
    await page.goto(`/clients/${acme}`);
    await card(page, "Matters").getByRole("link", { name: "Vendor NDA" }).click();
    await expect(page).toHaveURL(`/matters/${await matterIdByNumber("1001.014")}`);
    await expectHydrated(actions(page));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vendor NDA");
    await expect(page).toHaveTitle("1001.014 Vendor NDA · Spector");
    await expect(page.getByText("1001.014 · Acme Corp", { exact: true }).getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${acme}`);

    // The way back is to Matters; the record's own name ends the trail.
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link")).toHaveText(["Matters"]);
    await expect(crumbs.getByRole("link", { name: "Matters" })).toHaveAttribute("href", "/matters");
    // The client's page stays mounted, hidden, for Back: only what shows counts.
    await expect(crumbs.locator('[aria-current="page"]:visible')).toHaveText("1001.014 Vendor NDA");
    await expect(page.getByRole("group", { name: "Quick actions" }).locator("a, button")).toHaveText(["Note", "Call", "Task", "Meeting", "Chat"]);

    const about = card(page, "About this matter");
    await expect(field(about, "Name")).toHaveText("Vendor NDA");
    await expect(field(about, "Number")).toHaveText("1001.014");
    await expect(field(about, "Practice area")).toHaveText("Commercial");
    await expect(field(about, "Jurisdiction")).toHaveText("New York");
    await expect(field(about, "Fee terms")).toHaveText("Flat fee");
    await expect(field(about, "Lead attorney")).toHaveText("Rachel Lee");
    await expect(field(about, "Originating attorney")).toHaveText("Marcus Ortiz");
    await expect(field(about, "Engagement")).toHaveText("Signed");
    await expect(field(about, "Opened")).toHaveText("Nov 30, 2026");
    await expect(field(about, "Closed")).toHaveText("—None");
    await expect(field(card(page, "Conflicts"), "Status")).toHaveText("Cleared");

    // Open in intake, and Drafting in Commercial's pipeline beneath it.
    await expect(intake(page).getByRole("button")).toHaveText(["New lead", "Consultation", "Conflicts", "Engagement", "Open", "Closed"]);
    await expect(stage(intake(page), "Open")).toHaveAttribute("aria-current", "step");
    const work = page.getByRole("toolbar", { name: "Commercial stages" });
    await expect(work.getByRole("button")).toHaveText(["Drafting", "Negotiating", "Signing"]);
    await expect(stage(work, "Drafting")).toHaveAttribute("aria-current", "step");
    await expect(page.getByText(/^In Drafting for \d+ days$/)).toBeVisible();

    await expect(page.getByRole("tablist", { name: "Matter record" }).getByRole("tab")).toHaveText(["Overview", "Activities"]);
    const overview = page.getByRole("tabpanel", { name: "Overview" });
    await expect(field(overview, "Opened")).toHaveText("Nov 30, 2026");
    await expect(field(overview, "Lead attorney")).toHaveText("Rachel Lee");
    await expect(card(page, "Client").getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${acme}`);
    await expect(card(page, "Parties").getByRole("listitem")).toHaveText([/^Northwind Logistics.*Related party$/]);

    // Three columns side by side: the matter, what happened on it, and who it's for.
    const left = (await about.boundingBox())!;
    const middle = (await overview.boundingBox())!;
    const right = (await card(page, "Client").boundingBox())!;
    expect(left.x + left.width).toBeLessThanOrEqual(middle.x);
    expect(middle.x + middle.width).toBeLessThanOrEqual(right.x);
    await expectAccessible(page);

    // A matter that isn't there for Rachel reads the same whatever the reason, and names nothing.
    const elsewhere = await createTestClient(ELSEWHERE, { firm: "Northgate Law PLLC" });
    const theirs = await addIntakeMatter(elsewhere, "GS-001", "Saddle patent", { firm: "Northgate Law PLLC" });
    for (const address of [`/matters/${theirs}`, "/matters/00000000-0000-4000-8000-000000000000", "/matters/not-a-matter"]) {
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This matter isn't available");
      await expect(page.getByText("Saddle patent")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Back to matters" })).toHaveAttribute("href", "/matters");
    }
  });

  test("Open is refused with the reason until conflicts are cleared and the engagement is signed", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-001", "Foundry lease", {
      stage: "Engagement",
      daysInStage: 2,
      practice_area: "Real estate",
      jurisdiction: "New York",
      fee_terms: "hourly",
      engagement_status: "sent",
    });
    await openMatter(page, id);
    await expect(stage(intake(page), "Engagement")).toHaveAttribute("aria-current", "step");
    await expect(page.getByText("In Engagement for 2 days", { exact: true })).toBeVisible();

    // Both reasons, each with the way to what's missing.
    await stage(intake(page), "Open").click();
    const refusal = page.getByRole("alert").filter({ hasText: "can't open yet" });
    await expect(refusal).toContainText("Foundry lease can't open yet.");
    await expect(refusal.getByRole("listitem")).toHaveText([/^Conflicts aren't cleared\./, /^The engagement isn't signed\./]);
    await expect(stage(intake(page), "Engagement")).toHaveAttribute("aria-current", "step");
    expect(await matterRow(id)).toMatchObject({ status: "intake", intakeStage: "Engagement" });

    // To Conflicts: a search, then cleared.
    const conflicts = card(page, "Conflicts");
    await refusal.getByRole("button", { name: "Go to Conflicts" }).click();
    await expect(conflicts.getByRole("button", { name: "Run conflict search" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field(conflicts, "Status")).toHaveText("In review");
    await expect(conflicts).toContainText("No possible conflicts found.");
    await conflicts.getByRole("button", { name: "Mark cleared" }).click();
    await expect(field(conflicts, "Status")).toHaveText("Cleared");

    // One reason left.
    await stage(intake(page), "Open").click();
    await expect(refusal.getByRole("listitem")).toHaveText([/^The engagement isn't signed\./]);
    const about = card(page, "About this matter");
    await refusal.getByRole("button", { name: "Go to Engagement" }).click();
    await expect(about.getByRole("button", { name: "Edit Engagement" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: "Signed" }).click();
    await expect(field(about, "Engagement")).toHaveText("Signed");

    // Now it opens, into Real estate's first stage, and the reason is gone.
    await stage(intake(page), "Open").click();
    await expect(stage(intake(page), "Open")).toHaveAttribute("aria-current", "step");
    await expect(refusal).toHaveCount(0);
    await expect(stage(page.getByRole("toolbar", { name: "Real estate stages" }), "Contract")).toHaveAttribute("aria-current", "step");
    expect(await matterRow(id)).toMatchObject({ status: "open", intakeStage: "Open", workStage: "Contract", conflicts_status: "cleared", engagement_status: "signed" });
  });

  test("Open refused for what changed since the page was read says what, and the record reads again", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-005", "Foundry expansion", {
      stage: "Engagement",
      practice_area: "Real estate",
      jurisdiction: "New York",
      fee_terms: "hourly",
    });
    await makeReadyToOpen(id);
    await openMatter(page, id);
    await expect(field(card(page, "Conflicts"), "Status")).toHaveText("Cleared");

    // Someone sends its conflicts back to review after the page was read.
    await sendConflictsBack(id);
    await stage(intake(page), "Open").click();
    const refusal = page.getByRole("alert").filter({ hasText: "can't open yet" });
    await expect(refusal.getByRole("listitem")).toHaveText([/^Conflicts aren't cleared\./]);
    await expect(refusal).not.toContainText("Everything it needs is in place");
    await expect(field(card(page, "Conflicts"), "Status")).toHaveText("In review");
    expect(await matterRow(id)).toMatchObject({ status: "intake", intakeStage: "Engagement" });
  });

  test("a stage that needs a property asks for it, then moves", async ({ page }) => {
    const required = await setStageRequired("Engagement", ["jurisdiction", "fee_terms"]);
    try {
      const client = await createTestClient(CLIENT);
      const id = await addIntakeMatter(client, "BI-002", "Kiln supply agreement", { stage: "Consultation", practice_area: "Commercial" });
      await openMatter(page, id);

      // Cancel leaves it where it was.
      await stage(intake(page), "Engagement").click();
      const dialog = page.getByRole("dialog", { name: "Move to Engagement" });
      await expect(dialog).toContainText("Fill these in to move Kiln supply agreement to Engagement.");
      await expect(dialog.getByRole("textbox", { name: "Jurisdiction" })).toBeFocused();
      await expect(dialog.getByRole("combobox", { name: "Fee terms" })).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(stage(intake(page), "Engagement")).toBeFocused();
      expect(await matterRow(id)).toMatchObject({ intakeStage: "Consultation", jurisdiction: null, fee_terms: null });

      // Each one is asked for, then Save moves it.
      await stage(intake(page), "Engagement").click();
      await dialog.getByRole("button", { name: "Save and move" }).click();
      await expect(dialog.getByText("Enter the jurisdiction.")).toBeVisible();
      await expect(dialog.getByText("Choose the fee terms.")).toBeVisible();
      await dialog.getByRole("textbox", { name: "Jurisdiction" }).fill("New York");
      await dialog.getByRole("combobox", { name: "Fee terms" }).click();
      await page.getByRole("option", { name: "Flat fee" }).click();
      await dialog.getByRole("button", { name: "Save and move" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(stage(intake(page), "Engagement")).toHaveAttribute("aria-current", "step");
      const about = card(page, "About this matter");
      await expect(field(about, "Jurisdiction")).toHaveText("New York");
      await expect(field(about, "Fee terms")).toHaveText("Flat fee");
      expect(await matterRow(id)).toMatchObject({ intakeStage: "Engagement", jurisdiction: "New York", fee_terms: "flat_fee" });
    } finally {
      await setStageRequired("Engagement", required);
    }
  });

  test("the conflict search lists the hit, and Mark cleared records it", async ({ page }) => {
    const former = await createTestClient(FORMER, { status: "former" });
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-003", "Supplier dispute", { stage: "Conflicts", daysInStage: 5 });
    await addPartyOrganization(id, FORMER, "adverse_party");
    await openMatter(page, id);

    // Five days in Conflicts is past its three.
    await expect(page.getByText("In Conflicts for 5 days", { exact: true })).toBeVisible();
    await expect(page.getByText("Stalled", { exact: true })).toBeVisible();

    const conflicts = card(page, "Conflicts");
    await expect(field(conflicts, "Status")).toHaveText("Not started");
    await expect(field(conflicts, "Last search")).toHaveText("Never");
    await expect(conflicts.getByRole("button", { name: "Mark cleared" })).toHaveCount(0);
    await conflicts.getByRole("button", { name: "Run conflict search" }).click();

    // The former client shares the adverse party's name; the matter's own client and party don't count.
    await expect(field(conflicts, "Status")).toHaveText("In review");
    await expect(conflicts).toContainText("1 possible conflict");
    const found = conflicts.getByRole("list", { name: `Matches for ${FORMER}` });
    await expect(found.getByRole("listitem")).toHaveText([`${FORMER}Former client`]);
    await expect(conflicts.getByRole("button", { name: "Search again" })).toBeVisible();

    await conflicts.getByRole("button", { name: "Mark cleared" }).click();
    await expect(field(conflicts, "Status")).toHaveText("Cleared");
    await expect(conflicts.getByRole("button", { name: "Mark cleared" })).toHaveCount(0);
    expect(await matterRow(id)).toMatchObject({ conflicts_status: "cleared" });
    const audit = await auditEventsFor(id);
    expect(audit.map((e) => e.action)).toEqual(expect.arrayContaining(["matter.conflicts_checked", "matter.conflicts_cleared"]));
    // The log keeps ids: everyone who reads the matter reads it, and a hit can be behind a wall.
    expect(audit.find((e) => e.action === "matter.conflicts_cleared")?.details).toMatchObject({ hits: [expect.objectContaining({ kind: "client", record_id: former })] });
    expect(JSON.stringify(audit)).not.toContain(FORMER);

    // The search's history: who started it, and who cleared it.
    await conflicts.getByRole("button", { name: "Conflicts history" }).click();
    const history = page.getByRole("dialog", { name: "Conflicts history" });
    await expect(history.getByRole("listitem")).toHaveText([/^In review → Cleared\s*Rachel Lee/, /^Not started → In review\s*Rachel Lee/]);
  });

  test("a property edit keeps its history, and the stage move shows on the timeline and the client's", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-004", "Forge permit appeal");
    await openMatter(page, id);

    const about = card(page, "About this matter");
    await about.getByRole("button", { name: "Edit Jurisdiction" }).click();
    await about.getByRole("textbox", { name: "Jurisdiction" }).fill("Delaware");
    await page.keyboard.press("Enter");
    await expect(field(about, "Jurisdiction")).toHaveText("Delaware");
    await about.getByRole("button", { name: "Jurisdiction history" }).click();
    await expect(page.getByRole("dialog", { name: "Jurisdiction history" }).getByRole("listitem")).toHaveText([/^Empty → Delaware\s*Rachel Lee/]);
    await page.keyboard.press("Escape");

    // A move is on the matter's timeline at once.
    await stage(intake(page), "Consultation").click();
    await expect(stage(intake(page), "Consultation")).toHaveAttribute("aria-current", "step");
    const overview = page.getByRole("tabpanel", { name: "Overview" });
    await expect(overview.getByRole("article", { name: /^Moved to Consultation/ })).toContainText("From New lead");
    await page.getByRole("tab", { name: "Activities" }).click();
    const activities = page.getByRole("tabpanel", { name: "Activities" });
    await activities.getByRole("radio", { name: "Stages" }).click();
    await expect(activities.getByRole("article")).toHaveText([/^Moved to Consultation by Rachel Lee/]);

    // Someone else moved it meanwhile: the move is refused, saying who and where, and the track shows it.
    const marcus = await asMember("marcus.ortiz@haleortiz.example");
    const moved = await marcus.rpc("move_matter", { target: id, to_stage: await stageId("Conflicts"), expected_stage: await stageId("Consultation") });
    expect(moved.error).toBeNull();
    expect(moved.data).toEqual({ moved: true });
    await stage(intake(page), "Engagement").click();
    await expect(page.getByRole("alert").filter({ hasText: "Marcus Ortiz moved it to Conflicts" })).toBeVisible();
    await expect(stage(intake(page), "Conflicts")).toHaveAttribute("aria-current", "step");
    expect(await matterRow(id)).toMatchObject({ intakeStage: "Conflicts" });

    // And on its client's timeline, named by the matter.
    await page.goto(`/clients/${client}`);
    await expect(page.getByRole("tabpanel", { name: "Overview" }).getByRole("article", { name: /^Moved to Conflicts/ })).toContainText("BI-004");
  });

  test("the matter record works by keyboard and passes axe", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-005", "Anvil trademark", { stage: "Consultation", practice_area: "Intellectual property" });
    await openMatter(page, id);

    // The track is one stop: the current stage takes the keyboard, and the arrows walk the others.
    await stage(intake(page), "Consultation").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(stage(intake(page), "Consultation")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(stage(intake(page), "New lead")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(stage(intake(page), "Conflicts")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(stage(intake(page), "Conflicts")).toHaveAttribute("aria-current", "step");
    await expect(stage(intake(page), "Conflicts")).toBeFocused();
    // The move shows at once; the track is busy until the database has it.
    await expect(intake(page)).not.toHaveAttribute("aria-busy", "true");
    expect(await matterRow(id)).toMatchObject({ intakeStage: "Conflicts" });
    await expectAccessible(page);

    // Open's refusal, read and passed by axe; then a stage that asks for fee terms, closed by Escape.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "can't open yet" })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press("ArrowLeft");
    await expect(stage(intake(page), "Engagement")).toBeFocused();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Move to Engagement" });
    await expect(dialog.getByRole("combobox", { name: "Fee terms" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(stage(intake(page), "Engagement")).toBeFocused();
  });
});
