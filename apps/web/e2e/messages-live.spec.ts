import { expect, test } from "@playwright/test";
import { CHANNELS, composer, log, openChannel, pageAs, send, sidebar } from "./messages-support";

/* Live delivery between browsers: each test opens two or three signed-in contexts. */

test.describe("live delivery", () => {
  test("a message Priya sends appears in Dana's open channel, and bolds the channel when Dana is elsewhere", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const priya = await pageAs(browser, "priya");
    await dana.goto("/messages", { waitUntil: "commit" });
    await openChannel(dana, CHANNELS.client);
    await priya.goto("/messages", { waitUntil: "commit" });
    await openChannel(priya, CHANNELS.client);
    const first = `live one ${Date.now()}`;
    await send(priya, first);
    await expect(log(dana).getByText(first, { exact: true })).toBeVisible({ timeout: 5_000 });

    await openChannel(dana, CHANNELS.general);
    const second = `live two ${Date.now()}`;
    await send(priya, second);
    await expect(sidebar(dana).getByRole("link", { name: `${CHANNELS.client} channel, unread` })).toBeVisible({ timeout: 5_000 });
    await dana.context().close();
    await priya.context().close();
  });

  test("an edit and a delete reach the other browser in place", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const sam = await pageAs(browser, "sam");
    for (const p of [dana, sam]) {
      await p.goto("/messages", { waitUntil: "commit" });
      await openChannel(p, CHANNELS.client);
    }
    const text = `changing ${Date.now()}`;
    await send(sam, text);
    await expect(log(dana).getByText(text, { exact: true })).toBeVisible();
    await composer(sam).press("ArrowUp");
    const box = sam.getByRole("textbox", { name: "Edit message" });
    await box.fill(`${text} again`);
    await box.press("Enter");
    const onDana = log(dana).getByRole("article").filter({ hasText: `${text} again` });
    await expect(onDana).toContainText("(edited)");
    const onSam = log(sam).getByRole("article").filter({ hasText: `${text} again` });
    await onSam.hover();
    await onSam.getByRole("button", { name: "Delete message" }).click();
    await sam.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(log(dana).getByText(`${text} again`)).toHaveCount(0);
    await dana.context().close();
    await sam.context().close();
  });

  test("typing shows under the composer and clears on send", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const priya = await pageAs(browser, "priya");
    for (const p of [dana, priya]) {
      await p.goto("/messages", { waitUntil: "commit" });
      await openChannel(p, CHANNELS.client);
    }
    await composer(priya).pressSequentially("Thinking about it");
    await expect(dana.getByText("Priya is typing…")).toBeVisible({ timeout: 5_000 });
    await composer(priya).press("Enter");
    await expect(dana.getByText("Priya is typing…")).toHaveCount(0, { timeout: 5_000 });
    await dana.context().close();
    await priya.context().close();
  });

  test("Priya shows active when her app is open", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const priya = await pageAs(browser, "priya");
    await priya.goto("/messages", { waitUntil: "commit" });
    await dana.goto("/messages", { waitUntil: "commit" });
    await expect(sidebar(dana).getByRole("link", { name: /^Priya Natarajan\s*, active/ })).toBeVisible({ timeout: 10_000 });
    await dana.context().close();
    await priya.context().close();
  });

  test("after going offline and back, missed messages appear once and in order", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const sam = await pageAs(browser, "sam");
    for (const p of [dana, sam]) {
      await p.goto("/messages", { waitUntil: "commit" });
      await openChannel(p, CHANNELS.client);
    }
    await dana.context().setOffline(true);
    const stamp = Date.now();
    await send(sam, `missed one ${stamp}`);
    await send(sam, `missed two ${stamp}`);
    await dana.context().setOffline(false);
    const one = log(dana).getByText(`missed one ${stamp}`, { exact: true });
    const two = log(dana).getByText(`missed two ${stamp}`, { exact: true });
    await expect(two).toBeVisible({ timeout: 15_000 });
    await expect(one).toHaveCount(1);
    await expect(two).toHaveCount(1);
    const y1 = (await one.boundingBox())!.y;
    const y2 = (await two.boundingBox())!.y;
    expect(y1).toBeLessThan(y2);
    await dana.context().close();
    await sam.context().close();
  });

  test("Priya, who isn't in a private conversation, never receives its messages or its typing", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const sam = await pageAs(browser, "sam");
    const priya = await pageAs(browser, "priya");
    // Dana and Sam's direct message: Priya isn't in it.
    await dana.goto("/messages", { waitUntil: "commit" });
    await sidebar(dana).getByRole("link", { name: /^Sam Reyes/ }).first().click();
    await sam.goto("/messages", { waitUntil: "commit" });
    await sidebar(sam).getByRole("link", { name: /^Dana Okafor/ }).first().click();
    await priya.goto("/messages", { waitUntil: "commit" });
    const streamed: string[] = [];
    priya.on("response", async (r) => {
      if (r.url().includes("/api/messages/live")) streamed.push(await r.text().catch(() => ""));
    });
    const secret = `between us ${Date.now()}`;
    await composer(sam).pressSequentially("typing");
    await composer(sam).fill(secret);
    await composer(sam).press("Enter");
    await expect(log(dana).getByText(secret, { exact: true })).toBeVisible();
    await priya.waitForTimeout(2_000);
    await priya.reload({ waitUntil: "commit" });
    expect(streamed.join("")).not.toContain(secret);
    await expect(priya.getByText(secret)).toHaveCount(0);
    await expect(sidebar(priya).getByRole("link", { name: /^Sam Reyes(, (active|away))?$/ })).toHaveCount(0);
    for (const p of [dana, sam, priya]) await p.context().close();
  });
});
