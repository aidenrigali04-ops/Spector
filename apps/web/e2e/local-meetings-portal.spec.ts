import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BELLHAVEN, CONTRACT, expectAccessible, expectHydrated } from "./docs-support";
import { PHONE, plant, sentTo, sidewaysScroll, signInHere, staffPage, withoutScripts } from "./portal-support";

/*
 * Meetings redesign, R4 (the client portal), on local mode's seeded firm. Dana has a call on the Bellhaven contract
 * dispute, with notes for the matter and a private one. She shares it with the client from its panel, under a name
 * written for them, with a recap made from a line of the shared notes. Rowan, at Bellhaven, finds it in their portal on a
 * phone, reads the recap and sees what's still needed from them; nothing the server sends has the firm's own title or
 * notes. Dana sees it reached them. The follow-up is shared too, before it happens: Rowan can put it in a calendar. Taken
 * out, it's gone, and its address says so. Whose portal has what, walls, merges and refiling are proven in
 * packages/db/test/meeting-shares.test.ts and src/server/portal/meetings.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

const run = Date.now().toString(36);
const ROWAN = { name: "Rowan Hale", email: "rowan.hale@example.com", password: "timber-lantern-83" };
const TITLE = `Weak on notice ${run}`;
const LINE = `Send us the signed lease by Friday (${run})`;
const OURS = `The notice went out late (${run})`;
const PRIVATE = `They would settle for less (${run})`;
const NAME = `Our call about the lease ${run}`;
const ASKED = `Signed lease ${run}`;
const FIRMS_OWN = [TITLE, OURS, PRIVATE];

let home = "";
let link = "";
let meeting = "";
let phone: BrowserContext;

test.beforeAll(async ({ browser }) => {
  home = `/portal/${await plant<string>({ op: "open" })}`;
  await plant({ op: "invite", client: BELLHAVEN, name: ROWAN.name, email: ROWAN.email });
  const until = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  // Asking makes a newer link, which signs them in.
  link = (
    await plant<{ link: string | null }>({ op: "ask", matter: CONTRACT.number, email: ROWAN.email, what: ASKED, example: "Every page, with both signatures", from: "2026-01-01", to: "2026-03-31", until })
  ).link!;
  phone = await browser.newContext(PHONE);
  // Signed in before anything is shared: the firm is told who would see it, and nobody does until then.
  const page = await phone.newPage();
  await page.goto(link);
  await signInHere(page, ROWAN.email, ROWAN.password);
  await expect(page.getByRole("heading", { level: 1, name: ASKED })).toBeVisible();
  await page.close();
});
test.afterAll(async () => {
  await phone.close();
  // The seeded firm is shared by every spec: nobody has the portal when this one is done, and nothing of it is there.
  await plant({ op: "turnOff", client: BELLHAVEN });
  await plant({ op: "noMeetings", client: BELLHAVEN });
});

const panelOf = (page: Page) => page.getByRole("complementary", { name: "File and share" }).filter({ visible: true });

test("Dana shares a call with its client, under a name for them and with a recap from the shared notes", async ({ browser }) => {
  const page = await staffPage(browser, "dana");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  meeting = new URL(page.url()).pathname;
  const panel = panelOf(page);
  await expect(panel.getByRole("button", { name: /^Share with the client/ })).toBeDisabled();

  // The firm's own name for it, which the client never sees.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(TITLE);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await panel.getByRole("button", { name: "File it" }).click();
  await panel.getByRole("combobox", { name: "Matter" }).fill("Bellhaven contract");
  await panel.getByRole("option", { name: new RegExp(CONTRACT.name) }).click();
  await panel.getByRole("button", { name: "File", exact: true }).click();
  await expect(panel.getByRole("link", { name: CONTRACT.name })).toBeVisible();

  const saved = (name: string | RegExp) => expect(page.getByRole("region", { name }).getByRole("status").first()).toHaveText("Saved", { timeout: 10_000 });
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await notes.click();
  await page.keyboard.type(LINE);
  await page.keyboard.press("Enter");
  await page.keyboard.type(OURS);
  await saved(/^Notes$/);
  await page.getByRole("textbox", { name: "Private notes" }).fill(PRIVATE);
  await saved(/^Private notes/);

  // What was just written is offered, line by line; the private note never is.
  await panel.getByRole("button", { name: `Share with ${BELLHAVEN}` }).click();
  const dialog = page.getByRole("dialog", { name: `Share with ${BELLHAVEN}` });
  await expect(dialog).toContainText(`${ROWAN.name} sees it there once it's sent.`);
  await expect(dialog.getByRole("button", { name: `Add “${OURS}”` })).toBeVisible();
  await expect(dialog).not.toContainText(PRIVATE);
  const name = dialog.getByRole("textbox", { name: "What they'll see it called" });
  await expect(name).toHaveValue("Meeting with Dana Okafor");
  await name.fill(NAME);
  await dialog.getByRole("button", { name: `Add “${LINE}”` }).click();
  await expect(dialog.getByRole("textbox", { name: /^Recap/ })).toHaveValue(LINE);
  await expect(dialog.getByRole("button", { name: `Add “${LINE}”` })).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: /^Have an attorney read it first/ })).not.toBeChecked();
  await shot(page, "50-share");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog).toBeHidden();
  const card = panel.getByRole("region", { name: "In the client portal" });
  await expect(card).toContainText(`As “${NAME}”, shared by Dana Okafor`);
  await expect(card).toContainText("Not read yet");
  await shot(page, "51-shared");
  await expectAccessible(page);
  await page.context().close();
});

test("on a phone, the client finds it, reads the recap and sees what's still needed, and nothing of the firm's own", async ({ browser }) => {
  const page = await phone.newPage();
  const sent = sentTo(page);
  await page.goto(home);
  const part = page.getByRole("region", { name: "Meetings" });
  // The call's time isn't up yet, so it's still with the ones to come, its recap already on it.
  const call = part.getByRole("listitem").filter({ hasText: NAME });
  await expect(call).toContainText("New");
  // Once: its recap isn't among the updates as well.
  await expect(page.getByText(LINE)).toHaveCount(0);
  await shot(page, "52-portal");
  await expectAccessible(page);
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

  await call.getByRole("link", { name: `Recap from Dana Okafor: ${NAME}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recap" })).toContainText(LINE);
  await expect(page.getByRole("region", { name: "What we need from you" }).getByRole("link", { name: `Add it: ${ASKED}` })).toBeVisible();
  await expect(page.getByText("Please don't forward it.")).toBeVisible();
  await shot(page, "53-portal-meeting");
  await expectAccessible(page);
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

  // Dana knows it reached them.
  const dana = await staffPage(browser, "dana");
  await expect(async () => {
    await dana.goto(meeting);
    await expect(panelOf(dana).getByRole("region", { name: "In the client portal" })).toContainText("Reached them", { timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await dana.context().close();

  // The page reads the same before its scripts are there.
  const plain = await withoutScripts(phone);
  await plain.goto(new URL(page.url()).pathname);
  await expect(plain.getByRole("region", { name: "Recap" })).toContainText(LINE);
  await plain.close();
  await sent.without(FIRMS_OWN);
  await page.close();
});

test("a meeting to come goes in their calendar, and one that's taken out is gone", async ({ browser }) => {
  const page = await staffPage(browser, "dana");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(meeting);
  const follow = panelOf(page).getByRole("button", { name: /^Schedule the follow-up/ });
  await expectHydrated(follow);
  await follow.click();
  await page.getByRole("dialog", { name: "Schedule the follow-up" }).getByRole("button", { name: "Schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Follow-up: ${TITLE}` })).toBeVisible();
  await panelOf(page).getByRole("button", { name: `Share with ${BELLHAVEN}` }).click();
  const dialog = page.getByRole("dialog", { name: `Share with ${BELLHAVEN}` });
  await expect(dialog.getByRole("textbox", { name: /^Something to read before you meet/ })).toBeVisible();
  await dialog.getByRole("textbox", { name: "What they'll see it called" }).fill(`Next call ${run}`);
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(panelOf(page).getByRole("region", { name: "In the client portal" })).toContainText(`Next call ${run}`);

  const theirs = await phone.newPage();
  const sent = sentTo(theirs);
  await theirs.goto(home);
  const next = theirs.getByRole("region", { name: "Meetings" }).getByRole("listitem").filter({ hasText: `Next call ${run}` });
  await expect(next).toContainText("Phone · With Dana Okafor");
  const add = next.getByRole("link", { name: `Add to my calendar: Next call ${run}` });
  await shot(theirs, "54-portal-next");
  await expectAccessible(theirs);
  const file = await phone.request.get((await add.getAttribute("href"))!);
  expect(file.headers()["content-type"]).toContain("text/calendar");
  const ics = (await file.text()).replace(/\r\n /g, "");
  expect(ics).toContain(`SUMMARY:Next call ${run} (`);
  expect(ics).not.toContain("Weak on notice");

  // Taken out, the client's page of it says so, and the recap they were sent on the first is still theirs.
  const [first] = await theirs.getByRole("link", { name: `Recap from Dana Okafor: ${NAME}` }).evaluateAll((links) => links.map((a) => a.getAttribute("href")!));
  await page.goto(meeting);
  const out = panelOf(page).getByRole("button", { name: "Take it out" });
  await expectHydrated(out);
  await out.click();
  const sure = page.getByRole("dialog", { name: "Take it out of their portal?" });
  await expect(sure).toContainText("What you've sent them about it stays with their updates.");
  await sure.getByRole("button", { name: "Take it out" }).click();
  await expect(panelOf(page).getByRole("button", { name: `Share with ${BELLHAVEN}` })).toBeVisible();
  await theirs.goto(first!);
  await expect(theirs.getByRole("status").filter({ hasText: "That meeting isn't open to you any more." })).toBeVisible();
  await expect(theirs.getByRole("region", { name: "Updates" })).toContainText(LINE);
  await sent.without(FIRMS_OWN);
  await theirs.close();
  await page.context().close();
});
