import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * Images in a document (Task 19): Insert > Image > Upload from computer, a pasted or dropped picture, and an image
 * pasted from another document, each made this document's own and served only to those who can read it; resized
 * from a corner (one undo step) or by Format > Image > Size, put back to its own size, and given alt text with
 * ⌘⌥Y. Every document a test changes is made for it.
 */

const PREFIX = "Images spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";

/** A 320 × 160 blue PNG, and a 200 × 100 red one. */
const BLUE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAUAAAACgCAIAAADywSLLAAABa0lEQVR42u3TQQkAAAgEwStjMuNbwhC+hIFJsLCpHuCpSAAGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGAysAhgYMDBgYDAwYGDAwICBwcCAgQEDg4EBAwMGBgwMBgYMDBgYMDAYGDAwYGAwMGBgwMCAgcHAgIEBAwMGBgMDBgYMDAYGDAwYGDAwGBgwMGBgMDBgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYMDAYGDAwICBwcCAgQEDAwYGAwMGBgwMGBgMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMBhYBTAwYGDAwGBgwMCAgQEDg4EBAwM3C4IY6PDAzluOAAAAAElFTkSuQmCC",
  "base64",
);
const RED_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAIAAABM5OhcAAAAzElEQVR42u3SMQ0AAAzDsKIpf0ADMxI7dlgygiiZFs5FAoyFsTAWGAtjYSwwFsbCWGAsjIWxwFgYC2OBsTAWxgJjYSyMBcbCWBgLjIWxMBYYC2NhLDAWxsJYYCyMhbHAWBgLY4GxMBbGAmNhLIwFxsJYGAuMhbEwFhgLY2EsMBbGwlhgLIyFscBYGAtjgbEwFsYCY2EsjAXGwlgYC4yFsTAWGAtjYSwwFsbCWGAsjIWxwFgYC2NhLBUwFsbCWGAsjIWxwFgYC2OBsfhtAXKhWkcYbIkWAAAAAElFTkSuQmCC";

const para = (value: string): TestDocContent => ({
  type: "paragraph",
  content: value ? [{ type: "text", text: value }] : [],
});
const doc = (...content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const images = (page: Page) => body(page).locator("[data-image]");
const sheets = (page: Page) => page.locator("[data-doc-sheet] > [data-page]");
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expectLeaseSettled(page);
  await expect.poll(() => sheets(page).count()).toBeGreaterThan(0);
  await expect(body(page)).toHaveAttribute("data-layout", "done");
}

const menu = async (page: Page, top: string, ...path: string[]) => {
  await page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: top }).click();
  for (const name of path) await page.getByRole("menuitem", { name, exact: true }).click();
};

/**
 * Clicks the n-th image until it's the selection, in a document that can still be edited. On a loaded machine a
 * click can land while the page is being laid out again; a document gone read-only fails here, saying so.
 */
async function selectImage(page: Page, n = 0) {
  await expect(body(page)).toHaveAttribute("contenteditable", "true");
  await expect(body(page)).toHaveAttribute("data-layout", "done");
  await expect(async () => {
    await images(page).nth(n).click();
    await expect(images(page).nth(n)).toHaveClass(/ProseMirror-selectednode/, { timeout: 2_000 });
  }).toPass();
}

/** The n-th image's shown width and height in the page's pixels, and whether it has loaded. */
const sizeOf = (page: Page, n = 0) =>
  images(page)
    .nth(n)
    .evaluate((el: HTMLElement) => {
      const img = el.querySelector("img")!;
      return { width: el.offsetWidth, height: el.offsetHeight, loaded: img.complete && img.naturalWidth > 0 };
    });

/** The id the n-th image is drawn from. */
const idOf = (page: Page, n = 0) =>
  images(page)
    .nth(n)
    .locator("img")
    .evaluate((img: HTMLImageElement) => img.getAttribute("src")?.split("/").pop() ?? "");

/** The image nodes a document's saved text holds. */
async function savedImages(id: string) {
  const found: { imageId: string; alt: string; width: number; height: number }[] = [];
  const walk = (node: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] }) => {
    if (node.type === "image") found.push(node.attrs as (typeof found)[number]);
    for (const child of node.content ?? []) walk(child as typeof node);
  };
  walk((await documentContent(id)) as Parameters<typeof walk>[0]);
  return found;
}

/** Insert > Image > Upload from computer, picking `file`, the caret at the end of the text. */
async function upload(page: Page, file = { name: "seal.png", buffer: BLUE }) {
  await body(page).click();
  await page.keyboard.press(`${MOD}+ArrowDown`);
  const chooser = page.waitForEvent("filechooser");
  await menu(page, "Insert", "Image", "Upload from computer");
  await (await chooser).setFiles({ ...file, mimeType: "image/png" });
}

test.use({ storageState: AUTH_STATE.dana });
test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

test("Insert > Image puts the picked image at the caret, fitted to the text, served to those who can read it", async ({
  page,
  browser,
}) => {
  const id = await createTestDocument({
    title: `${PREFIX} upload`,
    matterNumber: CONTRACT.number,
    content: doc(para("The seal follows.")),
  });
  await openDocument(page, id);
  await upload(page);
  await expect(images(page)).toHaveCount(1);
  await expect.poll(() => sizeOf(page)).toEqual({ width: 320, height: 160, loaded: true });
  await saved(page);
  await expect.poll(async () => (await savedImages(id)).length).toBe(1);
  const [stored] = await savedImages(id);
  expect(stored).toMatchObject({ alt: "", width: 320, height: 160 });
  expect(stored!.imageId).toMatch(/^[0-9a-f-]{36}$/);

  // There after a reload.
  await openDocument(page, id);
  await expect.poll(() => sizeOf(page)).toEqual({ width: 320, height: 160, loaded: true });

  // Read through the matter's wall: on the open matter, Dana's link and Priya's answer with a signed read; on the
  // walled one, Priya, off its team, gets nothing.
  const url = `/api/docs/images/${stored!.imageId}`;
  expect((await page.request.get(url, { maxRedirects: 0 })).status()).toBe(302);
  const priyas = await browser.newContext({ storageState: AUTH_STATE.priya });
  try {
    expect((await priyas.request.get(url, { maxRedirects: 0 })).status()).toBe(302);
    const walled = await createTestDocument({
      title: `${PREFIX} walled`,
      matterNumber: "2026-0003",
      content: doc(para("Ridgeway's seal.")),
    });
    await openDocument(page, walled);
    await upload(page);
    await expect.poll(() => sizeOf(page)).toMatchObject({ loaded: true });
    const hidden = await idOf(page);
    expect((await page.request.get(`/api/docs/images/${hidden}`, { maxRedirects: 0 })).status()).toBe(302);
    expect((await priyas.request.get(`/api/docs/images/${hidden}`, { maxRedirects: 0 })).status()).toBe(404);
  } finally {
    await priyas.close();
  }
});

test("a corner drag resizes it, keeping its shape, in one undo step; Size and Original size do it from the keyboard", async ({
  page,
}) => {
  // A drag, an undo, two dialogs and four menu walks: under a loaded machine it needs more than the usual minute.
  test.slow();
  const id = await createTestDocument({
    title: `${PREFIX} resize`,
    matterNumber: CONTRACT.number,
    content: doc(para("Exhibit A.")),
  });
  await openDocument(page, id);
  await upload(page);
  await expect.poll(() => sizeOf(page)).toEqual({ width: 320, height: 160, loaded: true });

  await selectImage(page);
  const handles = images(page).first().locator("[data-image-handle]");
  await expect(handles).toHaveCount(4);
  const corner = images(page).first().locator("[data-image-handle][data-corner=se]");
  const box = (await corner.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 10, { steps: 6 });
  await page.mouse.move(box.x - 100, box.y + 10, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await sizeOf(page)).width).toBeLessThan(240);
  const dragged = await sizeOf(page);
  expect(Math.abs(dragged.height - dragged.width / 2)).toBeLessThanOrEqual(1);

  // One undo step puts it back.
  await page.keyboard.press(`${MOD}+z`);
  await expect.poll(async () => (await sizeOf(page)).width).toBe(320);

  // Format > Image > Size: a width in inches, the height following.
  await selectImage(page);
  await menu(page, "Format", "Image", "Size");
  const dialog = page.getByRole("dialog", { name: "Size" });
  await expect(dialog).toBeVisible();
  const width = dialog.getByLabel("Width (inches)");
  await expect(width).toHaveValue("3.33");
  await width.fill("1");
  await expect(dialog.locator("output")).toHaveText("0.5");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect.poll(() => sizeOf(page)).toMatchObject({ width: 96, height: 48 });

  // Original size.
  await menu(page, "Format", "Image", "Original size");
  await expect.poll(() => sizeOf(page)).toMatchObject({ width: 320, height: 160 });
  await saved(page);
  await expect.poll(async () => (await savedImages(id))[0]).toMatchObject({ width: 320, height: 160 });
});

test("⌘⌥Y gives it alt text, which the page reads out; the page passes axe with an image selected", async ({
  page,
}) => {
  const id = await createTestDocument({
    title: `${PREFIX} alt`,
    matterNumber: CONTRACT.number,
    content: doc(para("The firm's seal.")),
  });
  await openDocument(page, id);
  await upload(page);
  await expect.poll(() => sizeOf(page)).toMatchObject({ loaded: true });
  await images(page).first().click();
  await page.keyboard.press(`${MOD}+Alt+KeyY`);
  const dialog = page.getByRole("dialog", { name: "Alt text" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Description").fill("Bellhaven's corporate seal");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(body(page).getByRole("img", { name: "Bellhaven's corporate seal" })).toBeVisible();
  await saved(page);
  await expect.poll(async () => (await savedImages(id))[0]?.alt).toBe("Bellhaven's corporate seal");
  await images(page).first().click();
  await expectAccessible(page);
});

test("File > Make a copy gives the copy its own images", async ({ page }) => {
  const id = await createTestDocument({
    title: `${PREFIX} original`,
    matterNumber: CONTRACT.number,
    content: doc(para("Original.")),
  });
  await openDocument(page, id);
  await upload(page);
  await expect.poll(() => sizeOf(page)).toMatchObject({ loaded: true });
  const original = await idOf(page);
  await saved(page);
  await expect.poll(async () => (await savedImages(id)).length).toBe(1);
  await menu(page, "File", "Make a copy");
  await expect(page).not.toHaveURL(new RegExp(id));
  await expect(body(page)).toBeVisible();
  await expect.poll(() => sizeOf(page)).toEqual({ width: 320, height: 160, loaded: true });
  const copy = await idOf(page);
  expect(copy).toMatch(/^[0-9a-f-]{36}$/);
  expect(copy).not.toBe(original);
  // The copy is called "Copy of …", which the prefix doesn't catch.
  const copyId = new URL(page.url()).pathname.split("/").pop()!;
  await deleteDocuments([copyId]);
});

test("a picture pasted or dropped in uploads; one pasted from another document becomes this one's own", async ({
  page,
}) => {
  const from = await createTestDocument({
    title: `${PREFIX} source`,
    matterNumber: CONTRACT.number,
    content: doc(para("Source.")),
  });
  await openDocument(page, from);
  await upload(page);
  await expect.poll(() => sizeOf(page)).toMatchObject({ loaded: true });
  const sourceId = await idOf(page);

  const id = await createTestDocument({
    title: `${PREFIX} target`,
    matterNumber: CONTRACT.number,
    content: doc(para("Target.")),
  });
  await openDocument(page, id);
  await body(page).click();
  await page.keyboard.press(`${MOD}+ArrowDown`);

  // Pasted from the other document, as its HTML comes on the clipboard.
  await body(page).evaluate((el, source) => {
    const data = new DataTransfer();
    data.setData("text/html", `<img data-image-id="${source}" src="/api/docs/images/${source}" alt="" width="320" height="160">`);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, sourceId);
  await expect(images(page)).toHaveCount(1);
  await expect.poll(() => idOf(page)).not.toBe(sourceId);
  await expect.poll(() => sizeOf(page)).toEqual({ width: 320, height: 160, loaded: true });

  // A table copied from Excel comes with a picture of it beside its HTML: it pastes as the table.
  await body(page).evaluate((el, base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.setData("text/html", "<table><tr><td>Rent</td><td>4,200</td></tr></table>");
    data.items.add(new File([bytes], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, RED_BASE64);
  await expect(body(page).locator("table")).toContainText("Rent");
  await expect(images(page)).toHaveCount(1);
  await page.keyboard.press(`${MOD}+ArrowDown`);

  // A picture on the clipboard as a file (a screenshot), then one dropped from the desktop.
  await body(page).evaluate((el, base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "screenshot.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, RED_BASE64);
  await expect(images(page)).toHaveCount(2);
  await expect.poll(() => sizeOf(page, 1)).toEqual({ width: 200, height: 100, loaded: true });

  const first = (await body(page).locator("p").first().boundingBox())!;
  await body(page).evaluate(
    (el, { base64, x, y }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], "dropped.png", { type: "image/png" }));
      const at = { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true };
      el.dispatchEvent(new DragEvent("dragover", at));
      el.dispatchEvent(new DragEvent("drop", at));
    },
    { base64: RED_BASE64, x: first.x + 4, y: first.y + first.height / 2 },
  );
  await expect(images(page)).toHaveCount(3);
  await saved(page);
  await expect.poll(async () => (await savedImages(id)).length).toBe(3);
  const ids = (await savedImages(id)).map((i) => i.imageId);
  expect(new Set(ids).size).toBe(3);
  expect(ids).not.toContain(sourceId);
});
