import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Asking Spector in a conversation (M3 Slice 6): Dana asks with @Spector in the seeded contract dispute's channel, follows
 * the answer to the message it rests on. The firm's records were read for it, so it isn't to share, and one that rests on
 * a record opens it. Asked again of the messages alone, it can be. A channel nobody can post in anymore is asked about
 * from a field of its own. A thread's summary is given none: she shares it, and Sam, in the same channel, sees nothing until
 * then. A thread is summed up on a phone. What's new to her is told
 * from All unreads, and in a channel from its New line. A search is answered from the messages it finds. What's still to
 * be done in a channel is found, and one of it made a task. And the main chat opens inside Messages. The answers are
 * recordings (packages/evals/fixtures/features/messages-*.json), so this is the page and its links, not what a model
 * would say. It runs with the records specs: Messages' own project serves a production build, which refuses recordings.
 */

const DISPUTE = "/messages/for/matter/5eed0000-0000-4000-8000-00000000a771";
const QUESTION = "Who is doing the redlines, and by when?";
const log = (page: Page) => page.getByRole("log").first();
const box = (page: Page) => page.getByRole("textbox", { name: /^Message #/ });
const card = (page: Page) => page.getByRole("region", { name: /^Spector/ });
const opened = async (page: Page) => {
  await page.goto(DISPUTE, { waitUntil: "commit" });
  await expect(log(page).getByText("On it. Redlines by Thursday.")).toBeVisible();
  await expectHydrated(box(page));
};

/** The markup's thread, which grows as answers are shared in it. */
const openThread = async (page: Page) => {
  await log(page).getByRole("button", { name: /^\d+ replies/ }).first().click();
  const thread = page.getByRole("complementary", { name: "Thread" });
  // The dev server compiles what a thread needs when the first one opens.
  await expect(thread.getByText("That's narrower than our last draft.")).toBeVisible({ timeout: 60_000 });
  return thread;
};

// The dev server compiles each page on first open.
test.setTimeout(180_000);
test.use({ storageState: AUTH_STATE.dana });

test("Dana asks in a channel, and follows the answer to its message", async ({ page }) => {
  await opened(page);

  await box(page).click();
  await page.keyboard.type("@");
  await expect(page.getByRole("option").first()).toContainText("Spector");
  await page.keyboard.press("Enter");
  await page.keyboard.type(QUESTION);
  await expect(page.getByText("Only you will see the answer.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Schedule for later" })).toHaveCount(0);
  await page.keyboard.press("Enter");

  await expect(card(page)).toContainText("Priya is taking 5.1 and said the redlines will be done by Thursday.");
  await expect(card(page)).toContainText("Only you can see this");
  await expect(box(page)).toHaveValue("");
  await expectAccessible(page);
  await shot(page, "messages-spector-answer");

  // To the message, which opens the conversation there: the answer is still beside it.
  await card(page).getByRole("link", { name: /^Go to the message from Priya/ }).first().click();
  await expect(page).toHaveURL(/\?m=/);
  await expect(card(page)).toContainText("Priya is taking 5.1");
  await expect(log(page).getByText("On it. Redlines by Thursday.")).toBeInViewport();

  // The matter's records were read for it, and not everyone in a channel may open each.
  await expect(card(page)).toContainText("Spector read the firm's records for this");
  await expect(card(page).getByRole("button", { name: "Share here" })).toHaveCount(0);

  // The same question, of the messages alone: that one everyone here could check, so it's one to share.
  await card(page).getByRole("button", { name: "Answer from the messages only" }).click();
  await expect(card(page).getByRole("button", { name: "Share here" })).toBeVisible();
  await expect(card(page)).toContainText("Priya is taking 5.1 and said the redlines will be done by Thursday.");
  await expect(card(page)).not.toContainText("the firm's records");
  await expect(card(page).getByRole("button", { name: "Answer from the messages only" })).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "messages-spector-messages-only");
});

test("a channel nobody can post in is still asked about, and nothing is posted there by it", async ({ page }) => {
  const name = `closed-${Date.now().toString(36)}`;
  await page.goto("/messages/channels", { waitUntil: "commit" });
  const add = page.getByRole("button", { name: "Add channels" });
  await expectHydrated(add);
  await add.click();
  await page.getByRole("menuitem", { name: "Create a channel" }).click();
  const making = page.getByRole("dialog", { name: "Create a channel" });
  await expect(making.getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.keyboard.type(name);
  await making.getByRole("button", { name: "Create channel" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expectHydrated(box(page));
  await page.keyboard.press("ControlOrMeta+Shift+I");
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByRole("tab", { name: "Settings" }).click();
  await details.getByRole("button", { name: "Archive channel" }).click();
  await page.getByRole("dialog", { name: `Archive #${name}?` }).getByRole("button", { name: "Archive channel" }).click();
  await expect(page.getByText("This channel is archived.")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "commit" });
  const field = page.getByRole("textbox", { name: "Ask Spector about this conversation" });
  await expectHydrated(field);
  await expect(page.getByText("Only you will see the answer.")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await field.fill("What is our hourly rate for Bellhaven?");
  await field.press("Enter");
  await expect(card(page)).toContainText("at $450 per hour");
  await expect(card(page).getByRole("button", { name: "Copy" })).toBeVisible();
  // There's nowhere to share it, so nothing speaks of sharing.
  await expect(card(page).getByRole("button", { name: /Share|messages only/ })).toHaveCount(0);
  await expect(field).toHaveValue("");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "messages-spector-archived-phone");
  await card(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(log(page).getByText("hourly rate")).toHaveCount(0);
});

test("a thread's summary is shared in the thread, and nobody sees it until then", async ({ page, browser }) => {
  const sams = await browser.newContext({ storageState: AUTH_STATE.sam });
  const sam = await sams.newPage();
  await opened(sam);
  await opened(page);
  const [hers, his] = [await openThread(page), await openThread(sam)];
  await hers.getByRole("button", { name: "Ask Spector" }).click();
  await page.getByRole("menuitem", { name: "Summarize this thread" }).click();
  await expect(card(page)).toContainText("Still open");
  await expect(his.getByText("Spector’s summary of this thread:")).toHaveCount(0);
  await expect(card(sam)).toHaveCount(0);
  await card(page).getByRole("button", { name: "Share in the thread" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(hers.getByText("Spector’s summary of this thread:").first()).toBeVisible();
  await expect(his.getByText("Spector’s summary of this thread:").first()).toBeVisible({ timeout: 30_000 });
  await expect(his.getByRole("link", { name: /^(Priya|Sam|Dana) .*(AM|PM)$/ }).first()).toHaveAttribute("href", /\/messages\/[0-9a-f-]+\?m=[0-9a-f-]+$/);
  await sams.close();
});

test("a question nobody answered in the channel is answered from the firm's records, which open, and isn't to share", async ({ page }) => {
  await opened(page);
  await box(page).click();
  await page.keyboard.type("@Spector What is our hourly rate for Bellhaven?");
  await page.keyboard.press("Enter");
  await expect(card(page)).toContainText("at $450 per hour");
  await expect(card(page)).toContainText("so it can't be shared");
  await expect(card(page).getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Share here" })).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "messages-spector-records");
  const [record] = await Promise.all([page.waitForEvent("popup"), card(page).getByRole("link", { name: /^Open Engagement letter/ }).click()]);
  await expect(record).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
  await expect(card(page)).toBeVisible();
  await card(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(card(page)).toHaveCount(0);
});

test("a thread is summed up on a phone, by its parts, and dismissed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await opened(page);
  const thread = await openThread(page);
  await thread.getByRole("button", { name: "Ask Spector" }).click();
  await page.getByRole("menuitem", { name: "Summarize this thread" }).click();
  await expect(card(page)).toContainText("Still open");
  await expect(card(page)).toContainText("Sam says 2.3 caps us at the contract price.");
  await expect(card(page).getByRole("button", { name: "Share in the thread" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "messages-spector-thread-phone");
  await card(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(card(page)).toHaveCount(0);
});

test("Dana is caught up on what's new everywhere, and in a channel from its New line, and nothing is marked read by it", async ({ page, browser }) => {
  const run = Date.now().toString(36);
  const sams = await browser.newContext({ storageState: AUTH_STATE.sam });
  const sam = await sams.newPage();
  await sam.goto("/messages");
  await sam.getByRole("link", { name: /firm-general/ }).first().click();
  const his = sam.getByRole("textbox", { name: "Message #firm-general" });
  await expectHydrated(his);
  const notes = Array.from({ length: 6 }, (_, i) => `Note ${i + 1} on the holiday hours (${run})`);
  for (const note of notes) {
    await his.fill(note);
    await his.press("Enter");
    await expect(log(sam).getByText(note)).toBeVisible();
  }
  await expect(sam.getByText("Sending")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/messages/unreads");
  const ask = page.getByRole("button", { name: "Catch me up" });
  await expectHydrated(ask);
  const general = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: "#firm-general" }) });
  await expect(general).toContainText(/new messages/);
  await ask.click();
  await expect(card(page)).toContainText("#firm-general");
  await expect(card(page)).toContainText(`Sam Reyes said: ${notes[5]}`);
  await expect(general.getByRole("button", { name: /^Mark as read/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "messages-catch-up-phone");

  await page.setViewportSize({ width: 1280, height: 860 });
  await card(page).getByRole("link", { name: "#firm-general" }).click();
  await expect(log(page).getByRole("separator", { name: "New messages" })).toBeVisible();
  await page.getByRole("button", { name: "Catch me up" }).click();
  await expect(card(page)).toContainText(`Sam Reyes said: ${notes[5]}`);
  await expect(card(page).getByRole("button", { name: /^Share/ })).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "messages-catch-up-new-line");
  await card(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(card(page)).toHaveCount(0);
  await sams.close();
});

test("a search is answered from the messages it finds, each point leading to its conversation", async ({ page }) => {
  await page.goto("/messages/search?q=Bellhaven");
  const ask = page.getByRole("button", { name: "Answer from these messages" });
  await expectHydrated(ask);
  await ask.click();
  await expect(card(page)).toContainText("the annual review is booked for January");
  await expect(card(page)).toContainText(/are in direct messages, which Spector reads only when it's asked in them/);
  await expect(card(page).getByRole("button", { name: /^Share/ })).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "messages-search-answer");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "messages-search-answer-phone");

  await page.setViewportSize({ width: 1280, height: 860 });
  await card(page).getByRole("link", { name: /^Go to the message from Sam Reyes in #bellhaven-contract-dispute/ }).click();
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]+\?m=/);
  await expect(log(page).getByText("counsel sent their markup on the settlement terms")).toBeInViewport();
  // Back at the search, the answer is still there.
  await page.goBack();
  await expect(card(page)).toContainText("the annual review is booked for January");
  await card(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(ask).toBeFocused();
});

test("what's still to be done in a channel is found, and Dana makes a task of one of them", async ({ page, browser }) => {
  await opened(page);
  const find = page.getByRole("button", { name: "Find action items" });
  await find.click();
  const redline = card(page).getByRole("listitem").filter({ hasText: "Redline section 5.1" });
  await expect(redline).toContainText(/Priya .*“by Thursday”/);
  await expect(card(page).getByRole("listitem").filter({ hasText: "Read the settlement markup" })).toContainText(/\(you\), “tonight”/);
  await expect(card(page).getByRole("button", { name: /^Share/ })).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "messages-action-items");

  // Nothing is a task until she saves it in the task's own dialog.
  await expect(page.getByRole("checkbox", { name: "Done: Redline section 5.1" })).toHaveCount(0);
  await redline.getByRole("button", { name: /^Make task/ }).click();
  const dialog = page.getByRole("dialog", { name: "Create or link a task" });
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Redline section 5.1");
  await dialog.getByRole("button", { name: "Create task" }).click();
  await page.getByRole("dialog", { name: "Tell the thread?" }).getByRole("button", { name: "Not now" }).click();
  await expect(redline).toContainText(/Task for Priya/);
  await expect(redline.getByRole("button", { name: /^Make task/ })).toHaveCount(0);
  await expect(log(page).getByRole("checkbox", { name: "Done: Redline section 5.1" })).toHaveCount(1);

  // It's on the message for the others too; what Spector found is hers alone.
  const sams = await browser.newContext({ storageState: AUTH_STATE.sam });
  const sam = await sams.newPage();
  await opened(sam);
  await expect(log(sam).getByRole("checkbox", { name: "Done: Redline section 5.1" })).toHaveCount(1);
  await expect(card(sam)).toHaveCount(0);
  await sams.close();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(redline).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "messages-action-items-phone");
  await card(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(card(page)).toHaveCount(0);
});

test("the main chat opens inside Messages: a question gets its own address there, and it's still there after a reload", async ({ page }) => {
  await opened(page);
  const sidebar = page.getByRole("complementary", { name: "Conversations" });
  await sidebar.getByRole("link", { name: "Spector", exact: true }).click();
  await expect(page).toHaveURL(/\/messages\/spector$/);
  await expect(sidebar.getByRole("link", { name: "Spector", exact: true })).toHaveAttribute("aria-current", "page");
  // The typing field the page starts with is replaced by the full one once it has loaded.
  await expect(page.locator("[data-composer-dock] .ProseMirror")).toBeVisible({ timeout: 60_000 });
  const asks = `What is an estoppel certificate for? (${Date.now().toString(36)})`;
  await page.getByRole("combobox", { name: "Message Spector" }).click();
  await page.keyboard.type(asks);
  // An answer is kept once it's all there: a page that goes before that takes the question with it.
  const answered = page.waitForEvent("requestfinished", { predicate: (r) => /\/api\/chats\/[^/]+\/messages$/.test(r.url()), timeout: 90_000 });
  await page.locator("[data-composer-dock] button[type=submit]").click();
  await expect(page).toHaveURL(/\/messages\/spector\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const chat = page.url();
  // A page that was left is kept in the document, hidden.
  const turn = page.getByTestId("chat-turn").filter({ visible: true });
  await expect(turn).toContainText(asks);
  await answered;
  await expect(sidebar).toBeVisible();
  await expectAccessible(page);
  await shot(page, "messages-spector-chat");

  await page.reload();
  await expect(turn).toContainText(asks);
  // A new one starts empty, and this one is among those to go back to.
  await page.getByRole("link", { name: "New chat", exact: true }).click();
  await expect(page).toHaveURL(/\/messages\/spector$/);
  await expect(turn).toHaveCount(0);
  await page.getByRole("region", { name: "Recent chats" }).getByRole("link", { name: asks }).click();
  await expect(page).toHaveURL(chat);
  await expect(turn).toContainText(asks);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "messages-spector-chat-phone");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/messages\//);
});
