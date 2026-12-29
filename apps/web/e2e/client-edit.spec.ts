import { expect, test, type Locator, type Page } from "@playwright/test";
import { asMember, AUTH_STATE, clientValues, createTestClient, deleteClientsNamed, expectAccessible, expectHydrated } from "./support";

/*
 * Editing a client in place, as in HubSpot: a property turns into its field where it is, saves on
 * Enter or when you leave it, and keeps a history of who changed it. Two people editing the same
 * property never overwrite each other unseen. Every client here is made for the test, and removed.
 */

const RECORD = "Tidewater Analytics";
const RENAMED = "Acme Tidewater";
const ALPHA = "Tidewater Alpha";
const BETA = "Tidewater Beta";

const card = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
/** A property's value: the dd beside its label. */
const field = (scope: Locator, label: string) => scope.locator(`dt:text-is("${label}") + dd`);

/** Saves made on the record fail, as if the server were down, until the returned function is called. */
async function failSaves(page: Page, id: string): Promise<() => Promise<void>> {
  const isAction = (url: URL) => url.pathname === `/clients/${id}`;
  await page.route(isAction, (route) =>
    route.request().method() === "POST" && route.request().headers()["next-action"] ? route.fulfill({ status: 500, body: "" }) : route.continue(),
  );
  return () => page.unroute(isAction);
}

/** The next save made on the record, answered in full. */
async function nextSave(page: Page, id: string, act: () => Promise<void>) {
  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === `/clients/${id}` && r.request().method() === "POST" && !!r.request().headers()["next-action"]);
  await act();
  await (await answered).finished();
}

/** Saves Industry, which reads the record again: the rest of the page follows what's saved. */
async function saveIndustry(page: Page, about: Locator, value: string) {
  await about.getByRole("button", { name: "Edit Industry" }).click();
  await about.getByRole("textbox", { name: "Industry" }).fill(value);
  await page.keyboard.press("Enter");
  await expect(field(about, "Industry")).toHaveText(value);
}

async function openRecord(page: Page, id: string) {
  await page.goto(`/clients/${id}`);
  const about = card(page, "About this client");
  await expectHydrated(about.getByRole("button", { name: "Edit Status" }));
  return about;
}

test.describe("editing a client in place, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    for (const name of [RECORD, RENAMED, ALPHA, BETA]) await deleteClientsNamed(name);
  });

  test("a property edited in the record saves, and its history shows who changed it and the earlier value", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);

    // A text property: Enter saves it.
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    const practice = about.getByRole("combobox", { name: "Practice area" });
    await expect(practice).toHaveValue("Commercial");
    await expect(practice).toBeFocused();
    await practice.fill("Real estate");
    await practice.press("Enter");
    await expect(field(about, "Practice area")).toHaveText("Real estate");

    // A choice saves when it's picked, and the rest of the record follows.
    await about.getByRole("button", { name: "Edit Status" }).click();
    await page.getByRole("option", { name: "Former" }).click();
    await expect(field(about, "Status")).toHaveText("Former");
    await expect(page.getByText("Organization · Former client", { exact: true })).toBeVisible();
    await expect.poll(() => clientValues(id)).toMatchObject({ status: "former", practice_area: "Real estate" });

    await page.reload();
    await expect(field(about, "Practice area")).toHaveText("Real estate");

    await field(about, "Status").hover();
    await about.getByRole("button", { name: "Status history" }).click();
    const history = page.getByRole("dialog", { name: "Status history" });
    await expect(history.getByRole("listitem")).toHaveText([/Client → Former.*Rachel Lee/]);
    await page.keyboard.press("Escape");

    await about.getByRole("button", { name: "Industry history" }).click();
    await expect(page.getByRole("dialog", { name: "Industry history" })).toContainText("No changes since this client was added.");
  });

  test("AI use says its consent on one line, with what it means beneath", async ({ page }) => {
    const id = await createTestClient(RECORD);
    const about = await openRecord(page, id);
    const word = field(about, "AI use").getByText("Not on file", { exact: true });
    const meaning = field(about, "AI use").getByText("Spector may read this client's files. Choose Declined to stop it.");
    const [w, m] = [await word.boundingBox(), await meaning.boundingBox()];
    // A squeezed row set "Not on file" a word to a line, beside its meaning.
    expect(w!.height).toBeLessThan(24);
    expect(m!.y).toBeGreaterThanOrEqual(w!.y + w!.height - 1);
  });

  test("Esc cancels an edit and leaves the value as it was", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);

    const edit = about.getByRole("button", { name: "Edit Practice area" });
    await edit.click();
    await about.getByRole("combobox", { name: "Practice area" }).fill("Tax");
    await page.keyboard.press("Escape");
    await expect(about.getByRole("combobox", { name: "Practice area" })).toHaveCount(0);
    await expect(field(about, "Practice area")).toHaveText("Commercial");
    await expect(edit).toBeFocused();

    // A choice closed without picking changes nothing either.
    await about.getByRole("button", { name: "Edit Status" }).click();
    await expect(page.getByRole("option", { name: "Lead" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(field(about, "Status")).toHaveText("Client");
    expect(await clientValues(id)).toMatchObject({ status: "client", practice_area: "Commercial" });
  });

  test("a cell in the index edits in place and the row stays where it is", async ({ page }) => {
    await createTestClient(ALPHA, { status: "lead" });
    const beta = await createTestClient(BETA, { status: "client" });
    await page.goto("/clients?q=tidewater&sort=status");
    const table = page.getByRole("table", { name: "Clients" });
    const names = table.locator('[data-col="name"] a');
    await expect(names).toHaveText([ALPHA, BETA]);

    const alpha = table.getByRole("row").filter({ hasText: ALPHA });
    await expectHydrated(alpha);
    await alpha.hover();
    await alpha.getByRole("button", { name: `Edit Status for ${ALPHA}` }).click();
    await page.getByRole("option", { name: "Former" }).click();
    await expect(alpha.locator('[data-col="status"]')).toHaveText("Former");
    // Sorted by status, Former would go last; the row stays put until the list is read again.
    await expect(names).toHaveText([ALPHA, BETA]);

    // A text cell: the email, saved on Enter.
    const betaRow = table.getByRole("row").filter({ hasText: BETA });
    await betaRow.hover();
    await betaRow.getByRole("button", { name: `Edit Email for ${BETA}` }).click();
    const email = betaRow.getByRole("textbox", { name: "Email" });
    await email.fill("office@tidewater.example");
    await email.press("Enter");
    await expect(betaRow.locator('[data-col="email"]')).toHaveText("office@tidewater.example");
    await expect.poll(() => clientValues(beta)).toMatchObject({ email: "office@tidewater.example" });

    await page.reload();
    await expect(names).toHaveText([BETA, ALPHA]);
  });

  test("when Marcus Ortiz saved first, Rachel sees his change and nothing is overwritten", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "lead", practice_area: "Commercial" });
    const about = await openRecord(page, id);
    await expect(field(about, "Status")).toHaveText("Lead");

    // Marcus saves while Rachel has the record open.
    const marcus = await asMember("marcus.ortiz@haleortiz.example");
    const { data, error } = await marcus.rpc("update_property", { target_object: "client", target_id: id, property: "status", expected: "lead", value: "client" });
    expect(error).toBeNull();
    expect(data).toEqual({ saved: true, value: "client" });

    await about.getByRole("button", { name: "Edit Status" }).click();
    await page.getByRole("option", { name: "Former" }).click();
    const note = about.getByRole("alert");
    await expect(note).toContainText("Marcus Ortiz changed Status a moment ago.");
    await expect(note).toContainText("Your change, Former, wasn't saved.");
    await expect(field(about, "Status")).toHaveText("Client");
    expect(await clientValues(id)).toMatchObject({ status: "client" });

    // Use mine saves over his, knowingly.
    await note.getByRole("button", { name: "Use mine" }).click();
    await expect(field(about, "Status")).toHaveText("Former");
    await expect(about.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => clientValues(id)).toMatchObject({ status: "former" });

    // Keep theirs leaves his value and puts the note away.
    await marcus.rpc("update_property", { target_object: "client", target_id: id, property: "practice_area", expected: "Commercial", value: "Employment" });
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await about.getByRole("combobox", { name: "Practice area" }).fill("Litigation");
    await page.keyboard.press("Enter");
    await expect(about.getByRole("alert")).toContainText("Your change, Litigation, wasn't saved.");
    await about.getByRole("button", { name: "Keep theirs" }).click();
    await expect(about.getByRole("alert")).toHaveCount(0);
    await expect(field(about, "Practice area")).toHaveText("Employment");
    expect(await clientValues(id)).toMatchObject({ practice_area: "Employment" });
  });

  test("a save that fails returns the old value with Couldn't save and Retry", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);

    const isAction = (url: URL) => url.pathname === `/clients/${id}`;
    await page.route(isAction, (route) =>
      route.request().method() === "POST" && route.request().headers()["next-action"] ? route.fulfill({ status: 500, body: "" }) : route.continue(),
    );
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await about.getByRole("combobox", { name: "Practice area" }).fill("Real estate");
    await page.keyboard.press("Enter");
    const alert = about.getByRole("alert");
    await expect(alert).toContainText("Couldn't save.");
    await expect(field(about, "Practice area")).toHaveText("Commercial");
    expect(await clientValues(id)).toMatchObject({ practice_area: "Commercial" });

    // Retry sends the same change again.
    await page.unroute(isAction);
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(field(about, "Practice area")).toHaveText("Real estate");
    await expect(about.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => clientValues(id)).toMatchObject({ practice_area: "Real estate" });
  });

  test("Retry and Use mine never save over a change that arrived after the failed save", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);
    const marcus = await asMember("marcus.ortiz@haleortiz.example");

    const allow = await failSaves(page, id);
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await about.getByRole("combobox", { name: "Practice area" }).fill("Real estate");
    await page.keyboard.press("Enter");
    await expect(about.getByRole("alert")).toContainText("Couldn't save.");
    await allow();

    // Marcus saves, and another save reads the record again: the field shows his value.
    await marcus.rpc("update_property", { target_object: "client", target_id: id, property: "practice_area", expected: "Commercial", value: "Employment" });
    await saveIndustry(page, about, "Logistics");
    await expect(field(about, "Practice area")).toHaveText("Employment");

    // Retry sends Rachel's change against what she saw when she made it, so his is shown, not overwritten.
    const note = about.getByRole("alert");
    await note.getByRole("button", { name: "Retry" }).click();
    await expect(note).toContainText("Marcus Ortiz changed Practice area");
    await expect(note).toContainText("Your change, Real estate, wasn't saved.");
    expect(await clientValues(id)).toMatchObject({ practice_area: "Employment" });

    // He changes it again while the note is up: Use mine is refused once more, so that change is seen too.
    await marcus.rpc("update_property", { target_object: "client", target_id: id, property: "practice_area", expected: "Employment", value: "Litigation" });
    await saveIndustry(page, about, "Shipping");
    await expect(field(about, "Practice area")).toHaveText("Litigation");
    await nextSave(page, id, () => note.getByRole("button", { name: "Use mine" }).click());
    await expect(field(about, "Practice area")).toHaveText("Litigation");
    await expect(note).toContainText("Your change, Real estate, wasn't saved.");
    expect(await clientValues(id)).toMatchObject({ practice_area: "Litigation" });

    // Now that Rachel has seen it, Use mine saves hers.
    await note.getByRole("button", { name: "Use mine" }).click();
    await expect(field(about, "Practice area")).toHaveText("Real estate");
    await expect(about.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => clientValues(id)).toMatchObject({ practice_area: "Real estate" });
  });

  test("a field whose save failed reopens with the change that wasn't saved, still checked against what was seen", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);
    const practice = about.getByRole("combobox", { name: "Practice area" });

    let allow = await failSaves(page, id);
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await practice.fill("Real estate");
    await practice.press("Enter");
    await expect(about.getByRole("alert")).toContainText("Couldn't save.");
    await expect(field(about, "Practice area")).toHaveText("Commercial");

    // Reopened, the field has what was typed. Esc lets it go, as it puts any edit back.
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await expect(practice).toHaveValue("Real estate");
    await practice.press("Escape");
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await expect(practice).toHaveValue("Commercial");
    await practice.fill("Litigation");
    await practice.press("Enter");
    await expect(about.getByRole("alert")).toContainText("Couldn't save.");
    await allow();

    // Marcus saves meanwhile and the record is read again. Rachel's change, reopened and saved, is
    // checked against what she saw when she made it: his is shown, not overwritten.
    const marcus = await asMember("marcus.ortiz@haleortiz.example");
    await marcus.rpc("update_property", { target_object: "client", target_id: id, property: "practice_area", expected: "Commercial", value: "Employment" });
    await saveIndustry(page, about, "Logistics");
    await expect(field(about, "Practice area")).toHaveText("Employment");
    await about.getByRole("button", { name: "Edit Practice area" }).click();
    await expect(practice).toHaveValue("Litigation");
    await practice.press("Enter");
    const note = about.getByRole("alert");
    await expect(note).toContainText("Marcus Ortiz changed Practice area");
    await expect(note).toContainText("Your change, Litigation, wasn't saved.");
    expect(await clientValues(id)).toMatchObject({ practice_area: "Employment" });

    // A new name typed in the header comes back the same way.
    allow = await failSaves(page, id);
    await page.getByRole("button", { name: "Edit name" }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill(RENAMED);
    await name.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't save." })).toBeVisible();
    await page.getByRole("button", { name: "Edit name" }).click();
    await expect(name).toHaveValue(RENAMED);
    await name.press("Escape");
    await allow();
    expect(await clientValues(id)).toMatchObject({ name: RECORD });
  });

  test("the tab keeps its title while saves refresh the record", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);
    await expect(page).toHaveTitle(`${RECORD} · Spector`);
    // Every change to the page is checked: the tab never falls back to the address, not for a frame.
    await page.evaluate(() => {
      const w = window as unknown as { untitled: number };
      w.untitled = 0;
      new MutationObserver(() => {
        if (!document.title) w.untitled++;
      }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    });

    for (const area of ["Tax", "Commercial", "Tax", "Commercial"]) {
      await about.getByRole("button", { name: "Edit Practice area" }).click();
      const practice = about.getByRole("combobox", { name: "Practice area" });
      await practice.fill(area);
      await practice.press("Enter");
      await expect.poll(() => clientValues(id)).toMatchObject({ practice_area: area });
      // The refresh after a save takes a moment; the title is watched through it.
      await page.waitForTimeout(600);
    }
    expect(await page.evaluate(() => (window as unknown as { untitled: number }).untitled)).toBe(0);
    await expect(page).toHaveTitle(`${RECORD} · Spector`);
  });

  test("editing works by keyboard alone, and the record passes axe while editing", async ({ page }) => {
    const id = await createTestClient(RECORD, { status: "client", practice_area: "Commercial" });
    const about = await openRecord(page, id);

    const edit = about.getByRole("button", { name: "Edit Practice area" });
    await edit.focus();
    await page.keyboard.press("Enter");
    const practice = about.getByRole("combobox", { name: "Practice area" });
    await expect(practice).toBeFocused();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Real estate");
    await expectAccessible(page);
    await page.keyboard.press("Enter");
    await expect(field(about, "Practice area")).toHaveText("Real estate");
    await expect(edit).toBeFocused();

    // The history is the next stop, and Esc brings the keyboard back to it.
    await page.keyboard.press("Tab");
    const historyButton = about.getByRole("button", { name: "Practice area history" });
    await expect(historyButton).toBeFocused();
    await page.keyboard.press("Enter");
    const history = page.getByRole("dialog", { name: "Practice area history" });
    await expect(history.getByRole("listitem")).toHaveText([/Commercial → Real estate.*Rachel Lee/]);
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(historyButton).toBeFocused();

    // A choice by keyboard. The list takes the keyboard on the current value, and Enter there
    // closes it with nothing changed: the keyboard is back on the property, the list stays shut.
    const editStatus = about.getByRole("button", { name: "Edit Status" });
    await editStatus.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option", { name: "Client" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(editStatus).toBeFocused();
    await expect(field(about, "Status")).toHaveText("Client");

    // Open, move, pick.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option", { name: "Client" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Former" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field(about, "Status")).toHaveText("Former");

    // The name, renamed by keyboard: the conflict check runs on the new name.
    await page.getByRole("button", { name: "Edit name" }).focus();
    await page.keyboard.press("Enter");
    const name = page.getByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue(RECORD);
    await name.fill(RENAMED);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(RENAMED);
    await expect(page).toHaveTitle(`${RENAMED} · Spector`);
    const check = page.getByRole("region", { name: "Conflict check" });
    await expect(check).toContainText(/The new name matches \d+ records? in the conflict check/);
    await expect(check.getByRole("listitem").filter({ hasText: "Acme Corp" }).first()).toBeVisible();
    await expectAccessible(page);
  });
});
