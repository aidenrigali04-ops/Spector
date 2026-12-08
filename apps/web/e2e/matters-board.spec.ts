import { expect, test, type Page } from "@playwright/test";
import {
  addIntakeMatter,
  asMember,
  AUTH_STATE,
  createTestClient,
  deleteClientsNamed,
  expectAccessible,
  makeReadyToOpen,
  matterRow,
  sendConflictsBack,
  setStageRequired,
  stageId,
} from "./support";

/*
 * The pipeline board, as HubSpot's deals board: a column for each stage with its count, cards
 * longest-waiting first, moved by dragging or from the keyboard. Hale & Ortiz LLP's intake board holds
 * every matter by its intake stage (New lead 1, Consultation 2, Conflicts 3, Engagement 3, Open 87,
 * Closed 139); its Litigation board holds the six open lawsuits. Every name is invented.
 */

const CLIENT = "Boardwalk Test Holdings LLC";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const board = (page: Page) => page.getByRole("region", { name: /board$/ });
/** A stage's column: its heading is the stage's name and its count. */
const column = (page: Page, stage: string) => board(page).getByRole("region", { name: new RegExp(`^${stage} \\d+$`) });
const headings = (page: Page) => board(page).getByRole("heading", { level: 2 });
const card = (page: Page, name: string) => board(page).getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
const cardLink = (page: Page, name: string) => board(page).getByRole("link", { name, exact: true });
const announced = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const filters = (page: Page) => page.getByRole("search", { name: "Filter matters" });
/**
 * Drags a card onto a stage's column. A board wider than the window scrolls to the column first, as a
 * person scrolls to it: Playwright scrolling the target mid-drag would cancel the drag before it starts.
 */
const dragCard = async (page: Page, name: string, stage: string) => {
  await column(page, stage).scrollIntoViewIfNeeded();
  await card(page, name).dragTo(column(page, stage));
};

test.describe("the board at a firm with 235 matters, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    await deleteClientsNamed(CLIENT);
  });

  test("the intake board counts each stage, and the pipeline menu switches to Litigation", async ({ page }) => {
    await page.goto("/matters");
    await page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: "Board" }).click();
    await expect.poll(() => param(page, "layout")).toBe("board");
    await expect(page.getByRole("button", { name: "Pipeline: Intake" })).toBeVisible();
    await expect(board(page)).toHaveAccessibleName("Intake board");
    await expect(headings(page)).toHaveText(["New lead 1", "Consultation 2", "Conflicts 3", "Engagement 3", "Open 87", "Closed 139"]);

    // A card says what waits on it: a conflict search to review, by its hits.
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(3);
    await expect(card(page, "Employment claim")).toContainText("Maria Lopez");
    await expect(card(page, "Employment claim")).toContainText("Review 2 hits");
    await expect(card(page, "Lease renewal: 826 Tanner Street")).toContainText("Ready to clear");

    // A long column shows 20 cards, and 20 more at a time.
    await expect(column(page, "Closed").getByRole("listitem")).toHaveCount(20);
    await column(page, "Closed").getByRole("button", { name: "Show 20 more" }).click();
    await expect(column(page, "Closed").getByRole("listitem")).toHaveCount(40);
    // The keyboard goes on to the first card it brought, rather than staying on the button.
    await expect(column(page, "Closed").getByRole("listitem").nth(20).getByRole("link")).toBeFocused();

    // The pipeline menu lists Intake, then each practice area's pipeline.
    await page.getByRole("button", { name: "Pipeline: Intake" }).click();
    await expect(page.getByRole("menuitemradio")).toHaveText([
      "Intake",
      "Commercial",
      "Corporate",
      "Employment",
      "Family",
      "Intellectual property",
      "Litigation",
      "Real estate",
      "Trusts & estates",
    ]);
    await page.getByRole("menuitemradio", { name: "Litigation" }).click();
    await expect(page.getByRole("button", { name: "Pipeline: Litigation" })).toBeVisible();
    await expect(board(page)).toHaveAccessibleName("Litigation board");
    await expect(headings(page)).toHaveText(["Pleadings 0", "Discovery 2", "Motion practice 1", "Settlement talks 2", "Trial prep 1"]);
    await expect.poll(() => param(page, "pipeline")).toMatch(UUID);

    // The index's search and filters narrow the board too, and the address keeps it all.
    await filters(page).getByRole("button", { name: "Lead attorney" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Marcus Ortiz" }).click();
    await page.keyboard.press("Escape");
    await expect(headings(page)).toHaveText(["Pleadings 0", "Discovery 0", "Motion practice 0", "Settlement talks 1", "Trial prep 0"]);
    await page.reload();
    await expect(page.getByRole("button", { name: "Pipeline: Litigation" })).toBeVisible();
    await expect(headings(page)).toHaveText(["Pleadings 0", "Discovery 0", "Motion practice 0", "Settlement talks 1", "Trial prep 0"]);

    // Table goes back to the list, with the filters kept.
    await page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: "Table" }).click();
    await expect(page.getByRole("table", { name: "Matters" })).toBeVisible();
    await expect(page.getByText(/^\d+–\d+ of \d+$/)).toHaveText("1–25 of 66");
  });

  test("dragging a matter to Open is refused with the reason until it's ready, then succeeds", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    // In Engagement with its fee terms (Engagement and Open both need them), so only conflicts and the
    // engagement letter keep it from opening.
    const id = await addIntakeMatter(client, "BW-001", "Boardwalk lease", { stage: "Engagement", practice_area: "Real estate", fee_terms: "hourly" });
    await page.goto("/matters?layout=board&q=boardwalk");
    await expect(headings(page)).toHaveText(["New lead 0", "Consultation 0", "Conflicts 0", "Engagement 1", "Open 0", "Closed 0"]);

    await dragCard(page, "Boardwalk lease", "Open");
    // Refused: the card is back where it was, saying why.
    await expect(card(page, "Boardwalk lease").getByRole("alert")).toContainText("Can't open yet");
    await expect(card(page, "Boardwalk lease").getByRole("alert")).toContainText("Conflicts aren't cleared.");
    await expect(card(page, "Boardwalk lease").getByRole("alert")).toContainText("The engagement isn't signed.");
    await expect(column(page, "Engagement").getByRole("listitem")).toHaveCount(1);
    await expect(headings(page)).toHaveText(["New lead 0", "Consultation 0", "Conflicts 0", "Engagement 1", "Open 0", "Closed 0"]);
    expect(await matterRow(id)).toMatchObject({ status: "intake", intakeStage: "Engagement" });

    // Once its conflicts are cleared and its engagement signed, it opens.
    await makeReadyToOpen(id);
    await page.reload();
    await dragCard(page, "Boardwalk lease", "Open");
    await expect(column(page, "Open").getByRole("listitem")).toHaveCount(1);
    await expect(headings(page)).toHaveText(["New lead 0", "Consultation 0", "Conflicts 0", "Engagement 0", "Open 1", "Closed 0"]);
    await expect.poll(async () => (await matterRow(id)).status).toBe("open");
    expect(await matterRow(id)).toMatchObject({ intakeStage: "Open", workStage: "Contract" });
  });

  test("a card refused Open for what changed since the board was read says what", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BW-005", "Boardwalk kiosk", { stage: "Engagement", practice_area: "Real estate", fee_terms: "hourly" });
    await makeReadyToOpen(id);
    await page.goto("/matters?layout=board&q=boardwalk");
    await expect(headings(page)).toHaveText(["New lead 0", "Consultation 0", "Conflicts 0", "Engagement 1", "Open 0", "Closed 0"]);

    // Someone sends its conflicts back to review after the board was read.
    await sendConflictsBack(id);
    await dragCard(page, "Boardwalk kiosk", "Open");
    const note = card(page, "Boardwalk kiosk").getByRole("alert");
    await expect(note).toContainText("Can't open yet");
    await expect(note).toContainText("Conflicts aren't cleared.");
    await expect(note).not.toContainText("Everything it needs is in place");
    await expect(note).not.toContainText("The engagement isn't signed.");
    expect(await matterRow(id)).toMatchObject({ status: "intake", intakeStage: "Engagement" });
  });

  test("a stage that needs a property asks for it on the board, then moves the card", async ({ page }) => {
    const before = await setStageRequired("Consultation", ["jurisdiction"]);
    try {
      const client = await createTestClient(CLIENT);
      const id = await addIntakeMatter(client, "BW-006", "Boardwalk variance", { stage: "New lead" });
      await page.goto("/matters?layout=board&q=boardwalk");
      await dragCard(page, "Boardwalk variance", "Consultation");
      const dialog = page.getByRole("dialog", { name: "Move to Consultation" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("textbox", { name: "Jurisdiction" }).fill("New York");
      await dialog.getByRole("button", { name: "Save and move" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(column(page, "Consultation").getByRole("listitem")).toHaveCount(1);
      await expect.poll(async () => (await matterRow(id)).intakeStage).toBe("Consultation");
      expect(await matterRow(id)).toMatchObject({ jurisdiction: "New York" });
    } finally {
      await setStageRequired("Consultation", before);
    }
  });

  test("a stalled card says how many days", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    // Consultation stalls after 7 days.
    await addIntakeMatter(client, "BW-002", "Boardwalk zoning", { stage: "Consultation", daysInStage: 12 });
    await addIntakeMatter(client, "BW-003", "Boardwalk signage", { stage: "Consultation", daysInStage: 2 });
    await page.goto("/matters?layout=board&q=boardwalk");

    // Longest-waiting first; only the stalled one counts its days.
    await expect(column(page, "Consultation").getByRole("link")).toHaveText(["Boardwalk zoning", "Boardwalk signage"]);
    await expect(card(page, "Boardwalk zoning")).toContainText("12d");
    await expect(card(page, "Boardwalk zoning")).toContainText("Stalled, 12 days in Consultation");
    await expect(card(page, "Boardwalk signage")).not.toContainText(/\d+d\b/);

    // On a practice area's board, a lawsuit that has sat in Settlement talks too long.
    await page.goto(`/matters?layout=board&pipeline=${await pipelineOf("Settlement talks", "Litigation")}`);
    await expect(card(page, "Greystone Construction v. Beacon Pharmacy")).toContainText(/\b\d+d\b/);
  });

  test("a card moves by keyboard, and the move is announced", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BW-004", "Boardwalk easement", { stage: "New lead", daysInStage: 1 });
    await addIntakeMatter(client, "BW-007", "Boardwalk survey", { stage: "New lead" });
    await page.goto("/matters?layout=board&q=boardwalk");

    // The board is one stop: the arrows walk its cards.
    await cardLink(page, "Boardwalk easement").focus();
    await page.keyboard.press("ArrowDown");
    await expect(cardLink(page, "Boardwalk survey")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(cardLink(page, "Boardwalk easement")).toBeFocused();

    // Shift+→ moves it a stage, and the keyboard stays on it.
    await page.keyboard.press("Shift+ArrowRight");
    await expect(column(page, "Consultation").getByRole("link", { name: "Boardwalk easement" })).toBeVisible();
    await expect(cardLink(page, "Boardwalk easement")).toBeFocused();
    await expect(announced(page, "Moved Boardwalk easement to Consultation")).toHaveCount(1);
    await expect.poll(async () => (await matterRow(id)).intakeStage).toBe("Consultation");

    // m opens Move to…, which lists every stage.
    await page.keyboard.press("m");
    const menu = page.getByRole("menu", { name: "Move Boardwalk easement" });
    await expect(menu.getByRole("menuitemradio")).toHaveText(["New lead", "Consultation", "Conflicts", "Engagement", "Open", "Closed"]);
    await menu.getByRole("menuitemradio", { name: "Conflicts" }).click();
    await expect(column(page, "Conflicts").getByRole("link", { name: "Boardwalk easement" })).toBeVisible();
    await expect(announced(page, "Moved Boardwalk easement to Conflicts")).toHaveCount(1);
    await expect.poll(async () => (await matterRow(id)).intakeStage).toBe("Conflicts");

    // Enter opens the record.
    await cardLink(page, "Boardwalk easement").focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/matters/${id}`);
  });

  test("a move someone else made first is refused, naming them", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BW-005", "Boardwalk permit", { stage: "Consultation" });
    await page.goto("/matters?layout=board&q=boardwalk");
    await expect(column(page, "Consultation").getByRole("listitem")).toHaveCount(1);

    // Marcus moves it to Conflicts while Rachel's board still shows it in Consultation.
    const marcus = await asMember("marcus.ortiz@haleortiz.example");
    const moved = await marcus.rpc("move_matter", { target: id, to_stage: await stageId("Conflicts"), expected_stage: await stageId("Consultation") });
    expect(moved.error).toBeNull();

    await dragCard(page, "Boardwalk permit", "Engagement");
    // Refused, naming who moved it; the board reads itself again and shows it where it is.
    await expect(card(page, "Boardwalk permit").getByRole("alert")).toContainText("Marcus Ortiz moved it to Conflicts");
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(1);
    await expect(column(page, "Consultation").getByRole("listitem")).toHaveCount(0);
    expect(await matterRow(id)).toMatchObject({ intakeStage: "Conflicts" });
  });

  test("a card someone else moved into a full column stays in view there, with its note", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    // Twenty-one matters waiting longer in Conflicts: a card just arrived there sorts past its first 20.
    for (let i = 1; i <= 21; i++) {
      await addIntakeMatter(client, `BW-1${String(i).padStart(2, "0")}`, `Boardwalk filing ${i}`, { stage: "Conflicts", daysInStage: 2 });
    }
    const id = await addIntakeMatter(client, "BW-006", "Boardwalk signage", { stage: "Consultation" });
    await page.goto("/matters?layout=board&q=boardwalk");
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(20);

    const marcus = await asMember("marcus.ortiz@haleortiz.example");
    const moved = await marcus.rpc("move_matter", { target: id, to_stage: await stageId("Conflicts"), expected_stage: await stageId("Consultation") });
    expect(moved.error).toBeNull();

    await dragCard(page, "Boardwalk signage", "Engagement");
    await expect(column(page, "Conflicts").getByRole("link", { name: "Boardwalk signage" })).toBeVisible();
    await expect(card(page, "Boardwalk signage").getByRole("alert")).toContainText("Marcus Ortiz moved it to Conflicts");
    await expect(column(page, "Consultation").getByRole("listitem")).toHaveCount(0);
    await expect(headings(page)).toHaveText(["New lead 0", "Consultation 0", "Conflicts 22", "Engagement 0", "Open 0", "Closed 0"]);
  });

  test("a click previews a card's matter, and the board passes axe", async ({ page }) => {
    await page.goto("/matters?layout=board");
    await expect(headings(page)).toHaveCount(6);
    await card(page, "Employment claim").click({ position: { x: 200, y: 50 } });
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByRole("heading", { name: "Employment claim" })).toBeVisible();
    await expect(page).toHaveURL(/\/matters\?layout=board$/);
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);

    await page.getByRole("button", { name: "Pipeline: Intake" }).click();
    await page.getByRole("menuitemradio", { name: "Commercial" }).click();
    await expect(board(page)).toHaveAccessibleName("Commercial board");
    await expectAccessible(page);
  });

  test("a record beside the preview stacks its columns, and Open record gives the record the page", async ({ page }) => {
    await page.goto("/matters?layout=board");
    await card(page, "Employment claim").click({ position: { x: 200, y: 50 } });
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByRole("heading", { name: "Employment claim" })).toBeVisible();

    // The client's name opens the client's record beside the matter's preview: the record lays itself
    // out in the room left to it, so its middle stays readable rather than a column of single words.
    await preview.getByRole("link", { name: "Maria Lopez" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Maria Lopez" })).toBeVisible();
    await expect(preview).toBeVisible();
    const overview = await page.getByRole("tabpanel", { name: "Overview" }).boundingBox();
    expect(overview!.width).toBeGreaterThan(400);

    // Open record goes to the whole record, so the preview of that record closes.
    await preview.getByRole("link", { name: "Open record" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Employment claim" })).toBeVisible();
    await expect(preview).toHaveCount(0);
  });

  test("beside the preview, the board's filters take a row under the pipeline and the layout", async ({ page }) => {
    await page.goto("/matters?layout=board");
    await card(page, "Employment claim").click({ position: { x: 200, y: 50 } });
    await expect(page.getByRole("complementary", { name: "Preview" }).getByRole("heading", { name: "Employment claim" })).toBeVisible();
    const pipeline = (await page.getByRole("button", { name: "Pipeline: Intake" }).boundingBox())!;
    const layout = (await page.getByRole("radiogroup", { name: "Layout" }).boundingBox())!;
    const search = (await filters(page).boundingBox())!;
    expect(Math.abs(layout.y + layout.height / 2 - (pipeline.y + pipeline.height / 2))).toBeLessThan(4);
    expect(search.y).toBeGreaterThanOrEqual(pipeline.y + pipeline.height);
  });
});

/** The id of the pipeline a stage is in. */
async function pipelineOf(stage: string, practiceArea: string): Promise<string> {
  const member = await asMember("rachel.lee@haleortiz.example");
  const { data, error } = await member.from("pipeline_stages").select("pipeline_id").eq("id", await stageId(stage, practiceArea));
  if (error) throw error;
  return data[0]!.pipeline_id;
}
