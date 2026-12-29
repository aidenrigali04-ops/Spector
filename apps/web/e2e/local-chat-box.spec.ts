import { expect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, SEEDED, type Person } from "./docs-support";
import { expectMenuAccessible } from "./messages-support";

/*
 * The chat box (docs/phases/m0-chat-box.md), on local mode's seeded firm: a sentence is written, the names in it become
 * chips, the tiles and the button follow, an empty chip asks for what is missing, and Send does what the button says.
 * All of it with the keyboard too, on a phone, and never with a name the person can't see.
 */

const TABS = { viewport: { width: 1280, height: 860 } };

async function home(browser: Browser, who: Person = "dana", more: Parameters<Browser["newContext"]>[0] = TABS) {
  const context = await browser.newContext({ storageState: AUTH_STATE[who], reducedMotion: "reduce", ...more });
  const page = await context.newPage();
  await page.goto("/dashboard");
  // The editor is in, and the names have come: the sentences to try are in the firm's own.
  await expect(page.locator("[data-composer-dock] .ProseMirror")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator("[data-composer-dock]").getByText(/Priya Natarajan|Sam Reyes|Dana Okafor/).first()).toBeAttached();
  return { page, box: page.getByRole("combobox", { name: "Message Spector" }), chips: page.locator("[data-composer-dock] .smart-chip-label"), done: () => context.close() };
}
const send = (page: Page) => page.locator("[data-composer-dock] button[type=submit]");
const TILES = 'section[aria-label="What Spector can do"]';
/** The heading the words are read under (Ask, Check, Write or Do): the page of tiles in front. */
const front = (page: Page) => page.locator(`${TILES} ul:not([inert])`);
const plus = (page: Page) => page.getByRole("button", { name: "Add to your message, or choose what Spector does" });
/** What the next question is sent with. */
async function asked(page: Page, ask: () => Promise<unknown>) {
  const [request] = await Promise.all([page.waitForRequest((r) => r.method() === "POST" && /\/api\/chats\/[0-9a-f-]{36}\/messages$/.test(r.url()), { timeout: 45_000 }), ask()]);
  return request.postDataJSON() as { text: string; chips?: { kind: string; label: string; at: number }[]; reads?: { id: string; name: string; part: string | null }[]; writes?: true };
}
async function clear(page: Page) {
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "Message Spector" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
}

test("names become chips as they're written, and the box says what Send will do", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  await expectAccessible(page);
  await expect(front(page)).toHaveAccessibleName("Ask");

  await box.click();
  await page.keyboard.type("Email Marcus Hale about the lease amendment ");
  await expect(chips).toHaveText(["Email", "Marcus Hale", SEEDED.lease.title]);
  await expect(front(page)).toHaveAccessibleName("Write");
  await expect(send(page)).toHaveText("Write email");
  await expect(page.getByRole("button", { name: /^Message/, pressed: true })).toContainText("Ready");
  await expect(page.getByTestId("composer-status")).toContainText(SEEDED.lease.title);

  // Backspace takes the space, then gives the words back; and they stay words.
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(chips).toHaveText(["Email", "Marcus Hale"]);
  await page.keyboard.type(" today");
  await expect(box).toContainText("about the lease amendment today");
  await expect(chips).toHaveText(["Email", "Marcus Hale"]);

  // What the words ask for changes with them.
  await clear(page);
  await page.keyboard.type("What is new in the Bellhaven contract dispute?");
  await expect(chips).toHaveText(["Bellhaven contract dispute"]);
  await expect(front(page)).toHaveAccessibleName("Ask");
  await expect(send(page)).toHaveText("Ask");
  await done();
});

test("it finishes a name, asks when, offers times that suit everyone, and opens the event filled in", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  await box.click();
  await page.keyboard.type("Schedule a call with pri");
  await expect(page.locator(".smart-rest")).toContainText("ya Natarajan");
  await page.keyboard.press("Tab");
  await expect(chips).toHaveText(["Priya Natarajan"]);

  await expect(page.getByRole("button", { name: "when?" })).toBeVisible();
  await page.keyboard.press("Tab");
  const times = page.getByRole("listbox", { name: "When?" });
  await expect(times.getByRole("option").first()).toContainText("You're both free");
  await expectAccessible(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chips).toHaveCount(2);
  await expect(send(page)).toHaveText("Book it");
  await expect(page.getByTestId("composer-status")).toHaveText(/Nothing is saved until you save it/);

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/calendar\/event\/new\?/);
  await expect(page.getByRole("textbox", { name: /title/i })).toHaveValue("Call with Priya Natarajan");
  await expect(page.getByText("Priya Natarajan").first()).toBeVisible();
  await done();
});

test("Send opens the list for what it can't do without, and a chip's card changes it", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  // What the plus lists starts the sentence, and the button asks for the file.
  await plus(page).click();
  await expectMenuAccessible(page);
  await page.getByRole("group", { name: "Check" }).getByRole("menuitem", { name: /^File review/ }).click();
  await expect(front(page)).toHaveAccessibleName("Check");
  await expect(box).toContainText("Review");
  await expect(send(page)).toHaveText("Choose a file");
  await send(page).click();
  const files = page.getByRole("listbox", { name: "Which file?" });
  await expect(files.getByRole("option", { name: /Attach a file/ })).toBeVisible();
  await files.getByRole("option", { name: new RegExp(SEEDED.demand.title) }).click();
  await expect(chips).toHaveText([SEEDED.demand.title]);
  await expect(send(page)).toHaveText("Review file");

  // The card: what it is, another in its place, its own words back.
  await page.locator(".smart-chip", { hasText: SEEDED.demand.title }).click();
  const card = page.getByRole("dialog", { name: SEEDED.demand.title });
  await expect(card.getByRole("link", { name: /Open document/ })).toHaveAttribute("href", /^\/docs\/[0-9a-f-]{36}$/);
  await expect(card.getByRole("button", { name: /The whole document/ })).toHaveAttribute("aria-current", "true");
  await expectAccessible(page, TILES);
  await card.getByRole("button", { name: "Choose another file" }).click();
  await page.getByRole("option", { name: new RegExp(SEEDED.lease.title) }).click();
  await expect(chips).toHaveText([SEEDED.lease.title]);

  // Remove takes the chip, and the box asks again.
  await page.locator(".smart-chip").click();
  await page.getByRole("dialog", { name: SEEDED.lease.title }).getByRole("button", { name: "Remove" }).click();
  await expect(chips).toHaveCount(0);
  await expect(send(page)).toHaveText("Choose a file");

  // Told to do without one, it is a question.
  await page.keyboard.press("Enter");
  await expect(files).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(files).toHaveCount(0);
  await expect(front(page)).toHaveAccessibleName("Ask");
  await expect(send(page)).toHaveText("Ask");
  await done();
});

test("it says what's wrong before anything is sent, and searches for conflicts in place", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  await box.click();
  // The book prints Celotex at 317.
  await page.keyboard.type("Is Celotex Corp. v. Catrett, 477 U.S. 318 (1986) good law?");
  await expect(chips).toHaveText(["Celotex Corp. v. Catrett, 477 U.S. 318 (1986)"]);
  await expect(page.locator("[data-composer-dock]").getByRole("status").filter({ hasText: "317" })).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page);

  await clear(page);
  await page.keyboard.type("Check for conflicts with Bellhaven Marine Supply ");
  await expect(send(page)).toHaveText("Check conflicts");
  await page.keyboard.press("Enter");
  const results = page.getByRole("region", { name: /conflicts/i });
  await expect(results).toContainText("Bellhaven Marine Supply Inc.");
  // Going on to something else, they're about nothing.
  await clear(page);
  await page.keyboard.type("Email Sam");
  await expect(results).toHaveCount(0);
  await done();
});

test("an invoice and an agreement open on who the sentence names", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  await box.click();
  await page.keyboard.type("Prepare an engagement letter for Marcus Hale ");
  await expect(send(page)).toHaveText("Prepare agreement");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  // The templates are read first, and a dev server builds that the first time.
  await expect(dialog).toContainText("New engagement letter", { timeout: 45_000 });
  await expect(dialog.getByRole("combobox", { name: "Client" })).toHaveValue("Bellhaven Marine Supply Inc.");
  await expect(dialog.getByRole("combobox", { name: "Signs for the client" })).toContainText("Marcus Hale");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await clear(page);
  await page.keyboard.type("Bill Ridgeway Holdings for unbilled time");
  await expect(chips).toHaveText(["Ridgeway Holdings LLC"]);
  await expect(send(page)).toHaveText("Prepare invoice");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/invoices\/new\?matter=[0-9a-f-]{36}$/);
  await done();
});

test("a question reads the document it names, and so does the next one until it's taken out", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  const { title } = SEEDED.lease;
  const status = page.getByTestId("composer-status");
  await box.click();
  await page.keyboard.type("What is the rent in the lease amendment, and does Marcus Hale agree?");
  await expect(chips).toHaveText([title, "Marcus Hale"]);
  await expect(status).toHaveText(`In context: ${title} · Quick`);
  const text = `What is the rent in the ${title}, and does Marcus Hale agree?`;
  // An answer is kept once it's all there: a page that goes before that takes the question with it.
  const answered = page.waitForEvent("requestfinished", { predicate: (r) => r.url().endsWith("/messages"), timeout: 45_000 });
  const first = await asked(page, () => page.keyboard.press("Enter"));
  expect(first).toMatchObject({ text, chips: [{ kind: "document", label: title, at: 24 }, { kind: "person", label: "Marcus Hale" }], reads: [{ name: title, part: null }] });

  // Sent, it reads as it did in the box, and its names open their pages.
  await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}$/);
  const turn = page.getByTestId("chat-turn").first();
  await expect(turn.getByRole("link", { name: title })).toHaveAttribute("href", `/docs/${first.reads![0]!.id}`);
  await expect(turn.getByRole("link", { name: "Marcus Hale" })).toHaveAttribute("href", /^\/clients\/people\/[0-9a-f-]{36}$/);
  const copied = await turn.locator("[data-smart=sent]").evaluate((sent) => {
    const all = document.createRange();
    all.selectNodeContents(sent);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(all);
    return getSelection()!.toString();
  });
  expect(copied).toBe(text);

  // The next question is about the same document, and the page says so; so does a reload.
  const kept = page.getByTestId("context-chips");
  for (const again of [false, true]) {
    if (again) {
      await answered;
      await page.reload();
    }
    await expect(kept).toHaveText(title);
    await expect(status).toHaveText(`Reads ${title} · Quick`);
  }
  await expect(page.locator("[data-composer-dock] .ProseMirror")).toBeVisible({ timeout: 45_000 });
  await expectAccessible(page);
  await box.click();
  await page.keyboard.type("Who signed it?");
  expect(await asked(page, () => page.keyboard.press("Enter"))).toEqual(expect.objectContaining({ text: "Who signed it?", reads: first.reads }));
  await page.getByRole("button", { name: `Remove ${title}` }).click();
  await expect(kept).toHaveCount(0);

  await done();
});

test("an email is written from the document it names, and says so for as long as it's changed", async ({ browser }) => {
  const { page, box, done } = await home(browser);
  const { title } = SEEDED.lease;
  const sent = async (text: string) => {
    const answered = page.waitForEvent("requestfinished", { predicate: (r) => r.url().endsWith("/messages"), timeout: 45_000 });
    const body = await asked(page, () => page.keyboard.press("Enter"));
    expect(body).toMatchObject({ text, reads: [{ name: title, part: null }] });
    await answered;
    return body;
  };
  await box.click();
  await page.keyboard.type("Email Marcus Hale about the lease amendment");
  await expect(page.getByTestId("composer-status")).toHaveText(`Writes from what you type and ${title} · Quick`);
  expect(await sent(`Email Marcus Hale about the ${title}`)).toMatchObject({ writes: true });

  // Said above the text. The words it takes from the document are found there, and one it can't fill is left blank.
  const labels = page.getByTestId("general-label");
  const texts = page.getByTestId("general-text");
  const written = `Written from ${title}, not checked against it`;
  await expect(labels).toHaveText([written]);
  await expect(texts).toContainText('"The term is extended by five years."');
  await expect(texts).not.toContainText("[quote not checked]");
  await expectAccessible(page);

  // Changed, it is still that email, still from that document. So it is after a reload.
  await box.click();
  await page.keyboard.type("Make it shorter");
  await sent("Make it shorter");
  await expect(labels).toHaveText([written, written]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Email Marcus Hale about the ${title}`);
  await page.reload();
  await expect(labels).toHaveText([written, written]);
  await expect(page.getByTestId("context-chips")).toHaveText(title);
  await done();
});

test("typing can start before the page has loaded, and nothing typed is lost", async ({ browser }) => {
  const { page, box, done } = await home(browser);
  const chat = await page.evaluate(async () => {
    const res = await fetch("/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    return ((await res.json()) as { id: string }).id;
  });
  // The page is there to type in; its scripts come when the sentence is half written.
  let come = () => {};
  const scripts = new Promise<void>((resolve) => (come = resolve));
  await page.route(/\/_next\/static\/.+\.js/, async (route) => {
    await scripts;
    await route.continue();
  });
  await page.goto(`/chats/${chat}`, { waitUntil: "commit" });
  await box.click();
  await page.keyboard.type("Email Marcus Hale about ");
  await expect(page.locator("[data-composer-dock] textarea")).toHaveValue("Email Marcus Hale about ");
  come();
  await page.keyboard.type("the lease amendment", { delay: 60 });
  await expect(page.locator("[data-composer-dock] .ProseMirror")).toBeFocused({ timeout: 45_000 });
  await page.keyboard.type(" today");
  await expect(box).toHaveText(`Email Marcus Hale about the ${SEEDED.lease.title} today`);
  await done();
});

test("a name someone can't see stays a word, and is never offered", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser, "priya");
  await box.click();
  await page.keyboard.type("What is new in the Ridgeway acquisition review ");
  await page.waitForTimeout(700);
  await expect(chips.filter({ hasText: "acquisition" })).toHaveCount(0);
  await clear(page);
  await page.keyboard.type("Review @acqui");
  await expect(page.getByRole("option")).toHaveCount(0);
  await done();
});

test("the keyboard does all of it", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser);
  await box.focus();
  // The plus is the next stop. Typing finds a thing in its menu, and choosing it starts the sentence and turns the tiles.
  await page.keyboard.press("Tab");
  await expect(plus(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.type("Conf");
  await expect(page.getByRole("menuitem", { name: /^Conflicts/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box).toBeFocused();
  await expect(box).toContainText("Check for conflicts with");
  await expect(front(page)).toHaveAccessibleName("Check");
  await expect(page.getByRole("button", { name: /^Conflicts/ })).toBeVisible();

  // Escape leaves the menu for where it was opened.
  await plus(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(plus(page)).toBeFocused();

  await clear(page);
  await page.keyboard.type("Review the demand letter ");
  await expect(chips).toHaveText([SEEDED.demand.title]);
  // Left onto the chip, Enter opens its card, Escape comes back to the words.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  const card = page.getByRole("dialog", { name: SEEDED.demand.title });
  await expect(card.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(box).toBeFocused();

  // "/" and "@" are the same list, and Escape leaves the words alone.
  await clear(page);
  await page.keyboard.type("/");
  // Only what works here: no /cite-check until checking citations is open.
  await expect(page.getByRole("listbox", { name: "Actions" }).getByRole("option")).toHaveText([/^\/send-for-signature/]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(box).toHaveText("/");
  await done();
});

test("on a phone nothing runs off the side, and the dark passes too", async ({ browser }) => {
  const { page, box, chips, done } = await home(browser, "dana", { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, colorScheme: "dark" });
  await box.tap();
  await page.keyboard.type("Prepare an engagement letter for Marcus Hale ");
  await expect(chips).toHaveText(["Marcus Hale"]);
  await expect(send(page)).toHaveText("Prepare agreement");
  const [button, form] = await Promise.all([send(page).boundingBox(), page.locator("[data-composer-dock] form").boundingBox()]);
  expect(button!.x + button!.width).toBeLessThanOrEqual(form!.x + form!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAccessible(page);
  await done();
});
