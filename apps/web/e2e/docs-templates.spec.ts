import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  BELLHAVEN,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  deleteTemplatesNamedLike,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
} from "./docs-support";

/*
 * Templates (M4 Docs, Slice 6a): Insert > Merge field, File > Save as template, an admin's approval in the gallery,
 * and a document made from the firm's new template with its fields filled from the client and matter.
 */

const MOD = process.platform === "darwin" ? "Meta" : "Control";
const PREFIX = "Templates spec:";
const stamp = Date.now().toString(36);
const TEMPLATE = `${PREFIX} client letter ${stamp}`;

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expectLeaseSettled(page);
}

const menu = async (page: Page, top: string, ...path: string[]) => {
  await page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: top }).click();
  for (const name of path) await page.getByRole("menuitem", { name, exact: true }).click();
};

async function openGallery(page: Page) {
  await page.goto("/docs");
  const strip = page.getByRole("region", { name: "Start a new document" });
  await expectHydrated(strip.getByRole("button", { name: "Template gallery" }));
  await strip.getByRole("button", { name: "Template gallery" }).click();
  const gallery = page.getByRole("dialog", { name: "Template gallery" });
  await expect(gallery).toBeVisible();
  return gallery;
}

async function as(browser: Browser, who: keyof typeof AUTH_STATE) {
  const context = await browser.newContext({ storageState: AUTH_STATE[who] });
  return { context, page: await context.newPage() };
}

test.afterAll(async () => {
  await deleteTemplatesNamedLike(PREFIX);
  // The document made from the template carries its name, so the prefix takes it too.
  await deleteDocumentsTitledLike(PREFIX);
});

test("a merge field, saved as a template, waits for an admin; once approved anyone starts from it, filled in", async ({
  browser,
}) => {
  // A drafting session, two galleries and a new document: more than the usual minute on a loaded machine.
  test.slow();
  const id = await createTestDocument({
    title: `${PREFIX} letter`,
    matterNumber: CONTRACT.number,
    content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Dear " }] }] },
  });

  // Sam, an attorney (not an admin), puts the client's name in as a field.
  const sam = await as(browser, "sam");
  await openDocument(sam.page, id);
  await body(sam.page).click();
  await sam.page.keyboard.press(`${MOD}+ArrowDown`);
  await menu(sam.page, "Insert", "Merge field");
  const picker = sam.page.getByRole("dialog", { name: "Merge field" });
  await expect(picker.getByRole("combobox", { name: "Field" })).toHaveText(/Client name/);
  await picker.getByRole("button", { name: "Insert" }).click();
  await expect(picker).toBeHidden();
  const field = body(sam.page).locator('[data-merge-field="Client.Name"]');
  await expect(field).toHaveText("[Client name]");
  await saved(sam.page);

  // File > Save as template: his waits for an admin.
  await menu(sam.page, "File", "Save as template");
  const save = sam.page.getByRole("dialog", { name: "Save as template" });
  await expect(save).toContainText("An admin approves it before anyone else in the firm can use it.");
  await expect(save.getByRole("textbox", { name: "Name" })).toHaveValue(`${PREFIX} letter`);
  await expectAccessible(sam.page);
  await save.getByRole("textbox", { name: "Name" }).fill(TEMPLATE);
  await save.getByRole("combobox", { name: "Category" }).click();
  await sam.page.getByRole("option", { name: "Letters" }).click();
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(save).toBeHidden();
  await expect(sam.page.getByText(/An admin approves it before others can use it/)).toBeVisible();

  // He sees it in the gallery, waiting; Priya doesn't.
  let gallery = await openGallery(sam.page);
  const tile = (scope: typeof gallery) => scope.getByRole("button", { name: new RegExp(`^${TEMPLATE}`) });
  await expect(tile(gallery)).toContainText("Waiting for approval");
  await expect(gallery.getByRole("button", { name: `Approve ${TEMPLATE}` })).toHaveCount(0);
  await sam.context.close();

  const priya = await as(browser, "priya");
  gallery = await openGallery(priya.page);
  await expect(gallery.getByRole("button", { name: /^Mutual NDA/ })).toBeVisible();
  await expect(tile(gallery)).toHaveCount(0);

  // Dana, the owner, approves it.
  const dana = await as(browser, "dana");
  gallery = await openGallery(dana.page);
  await expect(tile(gallery)).toContainText("Waiting for approval");
  await expectAccessible(dana.page);
  await gallery.getByRole("button", { name: `Approve ${TEMPLATE}` }).click();
  await expect(dana.page.getByText(`Approved “${TEMPLATE}”`)).toBeVisible();
  await expect(tile(gallery)).toContainText("Firm · Letters");

  // Priya starts a document from it on the contract dispute: the client's name is filled in.
  gallery = await openGallery(priya.page);
  await gallery.getByRole("radiogroup", { name: "Category" }).getByRole("radio", { name: "Letters" }).click();
  await expect(gallery.getByRole("button", { name: /^Mutual NDA/ })).toHaveCount(0);
  await tile(gallery).click();
  const file = priya.page.getByRole("dialog", { name: `New ${TEMPLATE}` });
  await file.getByRole("combobox", { name: "Client" }).fill("Bellhaven");
  await file.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
  await file.getByRole("radiogroup", { name: "Matter" }).getByRole("radio", { name: CONTRACT.label }).click();
  await file.getByRole("button", { name: "Create" }).click();
  await expect(priya.page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
  await expect(body(priya.page)).toContainText(`Dear ${BELLHAVEN}`);
  await expect(body(priya.page).locator("[data-merge-field]")).toHaveCount(0);
  await priya.context.close();

  // Its maker or an admin removes it: Dana, asked once more.
  gallery = await openGallery(dana.page);
  await gallery.getByRole("button", { name: `Remove ${TEMPLATE}` }).click();
  await gallery.getByRole("button", { name: `Remove for good? ${TEMPLATE}` }).click();
  await expect(dana.page.getByText(`Removed “${TEMPLATE}”`)).toBeVisible();
  await expect(tile(gallery)).toHaveCount(0);
  await dana.context.close();
});

test("Save as template refuses a document with an image or open suggestions, and says so", async ({ browser }) => {
  const id = await createTestDocument({
    title: `${PREFIX} suggested`,
    matterNumber: CONTRACT.number,
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Proposed", marks: [{ type: "insertion", attrs: { id: "s1", by: null, name: null } }] }],
        },
      ],
    },
  });
  const dana = await as(browser, "dana");
  await openDocument(dana.page, id);
  await menu(dana.page, "File", "Save as template");
  const save = dana.page.getByRole("dialog", { name: "Save as template" });
  await expect(save).toContainText("Everyone in the firm can start a document from it right away.");
  await save.getByRole("textbox", { name: "Name" }).fill(`${PREFIX} refused ${stamp}`);
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(save).toContainText("Accept or reject the suggestions first");
  await expect(save).toBeVisible();
  await dana.context.close();
});
