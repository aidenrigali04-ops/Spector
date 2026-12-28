import { expect, test } from "@playwright/test";
import { CHANNELS, choose, composer, log, openChannel, openDirect, pageAs, ready, send, sidebar } from "./messages-support";

/*
 * Live delivery between browsers: each test opens two or three signed-in contexts. Priya isn't in the Bellhaven
 * client channel (its members are Dana and Sam), so her tests use the contract dispute's channel, where all three are.
 */

test.describe("live delivery", () => {
  test("a message Priya sends appears in Dana's open channel, and bolds the channel when Dana is elsewhere", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const priya = await pageAs(browser, "priya");
    await dana.goto("/messages", { waitUntil: "commit" });
    await openChannel(dana, CHANNELS.dispute);
    await priya.goto("/messages", { waitUntil: "commit" });
    await openChannel(priya, CHANNELS.dispute);
    const first = `live one ${Date.now()}`;
    await send(priya, first);
    await expect(log(dana).getByText(first, { exact: true })).toBeVisible({ timeout: 5_000 });

    await openChannel(dana, CHANNELS.general);
    const second = `live two ${Date.now()}`;
    await send(priya, second);
    await expect(sidebar(dana).getByRole("link", { name: `${CHANNELS.dispute} channel, unread` })).toBeVisible({ timeout: 5_000 });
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
    await choose(sam, onSam, "Delete message");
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
      await openChannel(p, CHANNELS.dispute);
    }
    await composer(priya).pressSequentially("Thinking about it");
    // A conversation left a moment ago can stay on the page, hidden, so only the one on screen counts.
    const typing = dana.getByText("Priya is typing…").filter({ visible: true });
    await expect(typing).toBeVisible({ timeout: 5_000 });
    await composer(priya).press("Enter");
    await expect(typing).toHaveCount(0, { timeout: 5_000 });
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

  for (const back of ["a link", "the browser's Back"] as const) {
    test(`coming back to a conversation by ${back} shows what was posted and deleted there meanwhile`, async ({ browser }) => {
      const dana = await pageAs(browser, "dana");
      const sam = await pageAs(browser, "sam");
      for (const p of [dana, sam]) {
        await p.goto("/messages", { waitUntil: "commit" });
        await openChannel(p, CHANNELS.client);
      }
      const stamp = Date.now();
      await send(sam, `taken back ${stamp}`);
      await expect(log(dana).getByText(`taken back ${stamp}`, { exact: true })).toBeVisible();
      await openChannel(dana, CHANNELS.general);

      const gone = log(sam).getByRole("article").filter({ hasText: `taken back ${stamp}` });
      await choose(sam, gone, "Delete message");
      await sam.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
      await expect(log(sam).getByText(`taken back ${stamp}`)).toHaveCount(0);
      await send(sam, `while away one ${stamp}`);
      // Further apart than the few seconds each read of the stream overlaps the last.
      await sam.waitForTimeout(6_000);
      await send(sam, `while away two ${stamp}`);
      await expect(sidebar(dana).getByRole("link", { name: `${CHANNELS.client} channel, unread` })).toBeVisible();
      // Unread since the first; Dana's stream hears of the second within two of its reads.
      await dana.waitForTimeout(2_000);

      const comeBack = async () => {
        if (back === "a link") return openChannel(dana, CHANNELS.client);
        await dana.goBack({ waitUntil: "commit" });
        await expect(dana.getByRole("heading", { level: 1, name: CHANNELS.client })).toBeVisible();
      };
      await comeBack();
      await expect(log(dana).getByText(`while away two ${stamp}`, { exact: true })).toBeVisible();
      await expect(log(dana).getByText(`while away one ${stamp}`, { exact: true })).toHaveCount(1);
      await expect(log(dana).getByText(`taken back ${stamp}`)).toHaveCount(0);
      // Either way it starts at what's new: the sidebar reloaded for it, so Back opens the conversation afresh too.
      await expect(log(dana).getByRole("separator", { name: "New messages" })).toHaveCount(1);
      // There and straight back, before anything reloads, and it still listens.
      await openChannel(dana, CHANNELS.general);
      await comeBack();
      await send(sam, `still live ${stamp}`);
      await expect(log(dana).getByText(`still live ${stamp}`, { exact: true })).toBeVisible();
      await dana.context().close();
      await sam.context().close();
    });
  }

  test("messages arrive again after the stream met an error page", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const sam = await pageAs(browser, "sam");
    const streams: string[] = [];
    dana.on("request", (r) => void (r.url().includes("/api/messages/live") && streams.push(r.url())));
    await dana.goto("/messages", { waitUntil: "commit" });
    await openChannel(dana, CHANNELS.general);
    // The channel's stream opens after the page answers keys: on a busy machine, after openChannel returns. It must
    // have been asked for before the next one is made to fail, or the 500 meant for the client channel's goes to it.
    const general = new URL(dana.url()).pathname.split("/").pop()!;
    await expect.poll(() => streams.some((u) => new URL(u).searchParams.get("channel") === general)).toBe(true);
    // The conversation's own stream answers 500, as a server restarting does: the browser won't try that one again.
    const asked: string[] = [];
    await dana.route("**/api/messages/live*", (route) => (asked.push(route.request().url()) > 1 ? route.fallback() : route.fulfill({ status: 500, body: "" })));
    await openChannel(dana, CHANNELS.client);
    await expect.poll(() => asked.length).toBeGreaterThan(1);
    expect(new URL(asked[1]!).search).toBe(new URL(asked[0]!).search);
    await sam.goto("/messages", { waitUntil: "commit" });
    await openChannel(sam, CHANNELS.client);
    const text = `after the error ${Date.now()}`;
    await send(sam, text);
    await expect(log(dana).getByText(text, { exact: true })).toBeVisible();
    await dana.context().close();
    await sam.context().close();
  });

  test("Priya, who isn't in a private conversation, never receives its messages or its typing", async ({ browser }) => {
    const dana = await pageAs(browser, "dana");
    const sam = await pageAs(browser, "sam");
    const priya = await pageAs(browser, "priya");
    // Dana and Sam's direct message: Priya isn't in it.
    await dana.goto("/messages", { waitUntil: "commit" });
    await openDirect(dana, "Sam Reyes");
    await sam.goto("/messages", { waitUntil: "commit" });
    await openDirect(sam, "Dana Okafor");
    await priya.goto("/messages", { waitUntil: "commit" });
    await ready(priya);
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
