import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { expectHydrated } from "./docs-support";
import { CHANNELS, choose, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, press, ready, said, send } from "./messages-support";

/*
 * What a firm needs of Messages as records: what a message said before, legal holds, exports, and how long messages
 * are kept. The lease renewal's channel is only used here, so a hold on it is in nobody else's way.
 */

test.use({ storageState: MESSAGES_AUTH.dana });

const LEASE = { path: "/matters/5eed0000-0000-4000-8000-00000000a772", name: "Bellhaven lease renewal", channel: "bellhaven-lease-renewal" };
const DISPUTE = { id: "5eed0000-0000-4000-8000-00000000a771", path: "/matters/5eed0000-0000-4000-8000-00000000a771", name: "Bellhaven contract dispute" };
const RIDGEWAY = "5eed0000-0000-4000-8000-00000000a773";

const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
const actions = async (page: Page, path: string) => {
  await page.goto(path, { waitUntil: "commit" });
  const button = page.getByRole("button", { name: "Actions", exact: true });
  await expectHydrated(button);
  await button.click();
  await expect(page.getByRole("menuitem", { name: "Open channel" })).toBeVisible();
};
const act = async (page: Page, path: string, item: string) => {
  await actions(page, path);
  await page.getByRole("menuitem", { name: item }).click();
};
const notified = (page: Page, text: string | RegExp) => expect(page.getByRole("status", { name: "Notifications" })).toContainText(text);
const edit = async (page: Page, from: string, to: string) => {
  await choose(page, said(log(page), from), "Edit message");
  await page.getByRole("textbox", { name: "Edit message" }).fill(to);
  await page.getByRole("textbox", { name: "Edit message" }).press("Enter");
  await expect(said(log(page), to)).toContainText("(edited)");
};
const remove = async (page: Page, text: string) => {
  await choose(page, said(log(page), text), "Delete message");
  await page.getByRole("dialog", { name: "Delete message?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(said(log(page), text)).toHaveCount(0);
};

test.describe("messages as records", () => {
  test("what an edited message said before is there for its author and the firm's owners, and for nobody else", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.dispute);
    await send(sam, `Meet at 2 on ${s}`);
    await edit(sam, `Meet at 2 on ${s}`, `Meet at 3 on ${s}`);
    await goTo(page, CHANNELS.dispute);
    for (const who of [page, sam]) {
      const edited = said(log(who), `Meet at 3 on ${s}`);
      await edited.getByRole("button", { name: "(edited), see earlier versions" }).click();
      const versions = who.getByRole("dialog", { name: "Earlier versions" }).getByRole("list", { name: "Versions, the latest first" }).getByRole("listitem");
      await expect(versions).toHaveText([new RegExp(`^Now.*Meet at 3 on ${s}$`), new RegExp(`^First sent.*Meet at 2 on ${s}$`)]);
      await expectAccessible(who);
      await who.keyboard.press("Escape");
      await expect(edited).toBeFocused();
    }
    const priya = await pageAs(browser, "priya");
    await goTo(priya, CHANNELS.dispute);
    const m = said(log(priya), `Meet at 3 on ${s}`);
    await expect(m).toContainText("(edited)");
    await expect(m.getByRole("button", { name: /earlier versions/ })).toHaveCount(0);
    await press(m, "More actions");
    await expect(priya.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await expect(priya.getByRole("menuitem", { name: "See earlier versions" })).toHaveCount(0);
    await sam.context().close();
    await priya.context().close();
  });

  test("on legal hold, nothing in the matter's channel can be deleted and neither can the matter, until it's released", async ({ page, browser }) => {
    const s = Date.now();
    const why = `Litigation expected with the landlord ${s}`;
    await act(page, LEASE.path, "Legal hold…");
    const place = page.getByRole("dialog", { name: "Place a legal hold" });
    await place.getByRole("button", { name: "Place hold" }).click();
    await expect(place).toContainText("Say why, for whoever reads this later.");
    await expectAccessible(page);
    await place.getByRole("textbox", { name: "Why" }).fill(why);
    await place.getByRole("button", { name: "Place hold" }).click();
    await notified(page, `${LEASE.name} is on legal hold`);

    // In its channel, everyone reads that it's on hold and why; only an owner or admin can change it.
    await act(page, LEASE.path, "Open channel");
    await expect(page.getByRole("heading", { level: 1, name: LEASE.channel })).toBeVisible();
    await ready(page);
    await expect(page.getByText("On legal hold: messages and files here can’t be deleted.").locator("..")).toContainText(why);
    await send(page, `kept by the hold ${s}`);
    await press(said(log(page), `kept by the hold ${s}`), "More actions");
    await expect(page.getByRole("menuitem", { name: /^Delete message/ })).toHaveAccessibleName(/On legal hold/);
    await expect(page.getByRole("menuitem", { name: /^Delete message/ })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expectAccessible(page);
    const priya = await pageAs(browser, "priya");
    await priya.goto(page.url(), { waitUntil: "commit" });
    // The page comes in parts, and a part is in it twice, once hidden, while it's put in its place.
    await ready(priya);
    const banner = priya.getByText("On legal hold: messages and files here can’t be deleted.");
    await expect(banner).toHaveCount(1);
    await expect(banner).toBeVisible();
    await expect(priya.getByRole("button", { name: "Manage" })).toHaveCount(0);
    await priya.context().close();

    // The matter stays too.
    await act(page, LEASE.path, "Delete");
    await expect(page.getByRole("dialog")).toContainText("It’s on legal hold, which keeps it and its messages.");
    await page.keyboard.press("Escape");

    // Settings lists what's on hold, and releases it.
    await page.goto("/settings/messages", { waitUntil: "commit" });
    const manage = page.getByRole("button", { name: `Manage the legal hold on ${LEASE.name}` });
    await expect(page.getByRole("listitem").filter({ has: manage })).toContainText(why);
    await expectHydrated(manage);
    await expectAccessible(page);
    await manage.click();
    await page.getByRole("dialog", { name: `${LEASE.name} is on legal hold` }).getByRole("button", { name: "Release hold" }).click();
    await page.getByRole("dialog", { name: "Release the legal hold?" }).getByRole("button", { name: "Release hold" }).click();
    await notified(page, `The legal hold on ${LEASE.name} was released`);
    await expect(page.getByText("No matter you can open is on legal hold.")).toBeVisible();
    await act(page, LEASE.path, "Open channel");
    await ready(page);
    await expect(page.getByText("On legal hold: messages and files here can’t be deleted.")).toHaveCount(0);
    await remove(page, `kept by the hold ${s}`);
  });

  test("a matter's messages come out as a ZIP that reads without Spector, for owners and admins only", async ({ page, browser }) => {
    const s = Date.now();
    const file = Buffer.from(`Synthetic term sheet ${s}`);
    await goTo(page, CHANNELS.dispute);
    await composer(page).locator("xpath=../..").getByLabel("Files to attach").setInputFiles({ name: `Terms: ${s}.txt`, mimeType: "text/plain", buffer: file });
    await composer(page).fill(`the terms ${s}`);
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await composer(page).press("Enter");
    await expect(said(log(page), `the terms ${s}`)).toBeVisible();
    await send(page, `<i>first words</i> ${s}`);
    await edit(page, `first words</i> ${s}`, `second words ${s}`);
    await send(page, `taken back ${s}`);
    await remove(page, `taken back ${s}`);

    await act(page, DISPUTE.path, "Export messages…");
    const dialog = page.getByRole("dialog", { name: "Export messages" });
    await expect(dialog).toContainText(/A ZIP file with everything in #bellhaven-contract-dispute: [\d,]+ messages and \d+ files?\./);
    await expectAccessible(page);
    const downloading = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Export" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^Bellhaven contract dispute messages \d{4}-\d\d-\d\d\.zip$/);
    await notified(page, /Exported [\d,]+ messages and \d+ files?/);
    await expect(dialog).toHaveCount(0);

    const zip = unzipSync(await readFile(await download.path()));
    const transcript = strFromU8(zip["transcript.html"]!);
    expect(transcript).toContain(`second words ${s}`);
    // Written by people, so nothing in it is markup.
    expect(transcript).toContain(`&#60;i&#62;first words&#60;/i&#62; ${s}`);
    expect(transcript).toMatch(new RegExp(`Deleted by Dana Okafor [\\s\\S]{0,200}It said:[\\s\\S]{0,80}taken back ${s}`));
    const data = JSON.parse(strFromU8(zip["messages.json"]!)) as { matter: { name: string }; messages: { text: string; deletedAt: string | null; earlier: { text: string; reason: string }[]; files: { name: string; path: string; sha256: string }[] }[] };
    expect(data.matter.name).toBe(DISPUTE.name);
    expect(data.messages.find((m) => m.text === `second words ${s}`)!.earlier.map((v) => v.text)).toEqual([`<i>first words</i> ${s}`]);
    expect(data.messages.find((m) => m.earlier.some((v) => v.text === `taken back ${s}`))).toMatchObject({ deletedAt: expect.any(String), earlier: [{ reason: "deleted" }] });
    const [sent] = data.messages.find((m) => m.text === `the terms ${s}`)!.files;
    expect(sent!.path).toMatch(new RegExp(`^files/\\d{4} Terms_ ${s}\\.txt$`));
    expect(Buffer.from(zip[sent!.path]!)).toEqual(file);
    const sum = createHash("sha256").update(file).digest("hex");
    expect(sent!.sha256).toBe(sum);
    expect(strFromU8(zip["files.csv"]!)).toContain(sum);

    await page.goto("/settings/audit", { waitUntil: "commit" });
    await expect(page.getByRole("row", { name: new RegExp(`Dana Okafor Exported the messages of ${DISPUTE.name}`) }).first()).toBeVisible();

    // Someone else isn't offered it, and the address doesn't answer them either.
    const priya = await pageAs(browser, "priya");
    await actions(priya, DISPUTE.path);
    for (const item of ["Legal hold…", "Export messages…"]) await expect(priya.getByRole("menuitem", { name: item })).toHaveCount(0);
    for (const id of [DISPUTE.id, RIDGEWAY]) expect((await priya.request.post(`/api/messages/export/${id}`, { data: {} })).status()).toBe(403);
    await priya.context().close();
  });

  test("a time limit asks first, says what it would take, and starts a day later", async ({ page, browser }) => {
    await page.goto("/settings/messages", { waitUntil: "commit" });
    const kept = page.getByRole("combobox", { name: "How long messages in public channels are kept" });
    await expectHydrated(kept);
    const pick = async (length: string) => {
      await kept.click();
      await page.getByRole("option", { name: length, exact: true }).click();
    };
    await expect(kept).toHaveText("Forever");
    await pick("90 days");
    const dialog = page.getByRole("dialog", { name: "Delete messages in public channels after 90 days?" });
    // Last year's holiday party, in its archived channel, and what other specs say was said long ago.
    await expect(dialog).toContainText(/[\d,]+ messages in \d+ conversations? are past that now\./);
    await expect(dialog).toContainText("Deleting starts a day from now");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(kept).toHaveText("Forever");
    await pick("90 days");
    await dialog.getByRole("button", { name: "Delete after 90 days" }).click();
    await notified(page, "Messages in public channels are deleted after 90 days");
    await expect(kept).toHaveText("90 days");
    await expect(page.getByRole("listitem").filter({ has: kept })).toContainText(/Set by Dana Okafor on .+, and starts on /);

    // Everyone can read how long messages are kept, where they are and in Settings; Priya can't change it.
    const priya = await pageAs(browser, "priya");
    await priya.goto("/settings/messages", { waitUntil: "commit" });
    await expect(priya.getByRole("listitem").filter({ hasText: "Public channels" })).toContainText("90 days");
    await expect(priya.getByText("Only owners and admins can change these.")).toBeVisible();
    await expect(priya.getByRole("combobox", { name: /are kept$/ })).toHaveCount(0);
    await goTo(priya, CHANNELS.general);
    await log(priya).evaluate((el) => (el.scrollTop = 0));
    await expect(log(priya).getByText(/^Messages here are deleted after 90 days, starting /)).toBeVisible();
    await priya.context().close();

    // Keeping them longer takes nothing away, so it doesn't ask.
    await pick("Forever");
    await notified(page, "Messages in public channels are kept forever");
    await expect(kept).toHaveText("Forever");
  });
});
