import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

// The seeded firm's ids (packages/db/src/seed-ids.ts).
const DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const RIDGEWAY_MATTER = "5eed0000-0000-4000-8000-00000000a773";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";

/*
 * Review once, commit once (F track, slice 2), as the people of local mode's seeded firm use it. A run is made
 * through the route a person's proposals come in by, then reviewed on its page.
 *
 *   Dana (owner)       reads four proposed changes, approves one in two tabs at once (one task is made), edits one
 *                      (it needs a decision again), skips one, and approves the one that asks for an attorney
 *   Priya (paralegal)  can't approve the attorney's one, and finds nothing at a run about the walled matter
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const item = (page: Page, text: string) => page.getByTestId("proposal").filter({ hasText: text });
const group = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });

test.describe.configure({ mode: "serial" });

let runUrl = "";
let walledUrl = "";

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("reads the proposed changes, and saves one exactly once from two tabs", async ({ page, context }) => {
    const made = await page.request.post("/api/workflows/runs", {
      data: {
        matter: DISPUTE,
        title: "After the call with the supplier's counsel",
        items: [
          { kind: "task.create", payload: { title: "Review spec: request the delivery log", assigneeId: DANA, dueAt: "2031-03-07T21:00:00.000Z" } },
          { kind: "task.create", payload: { title: "Review spec: draft the reply", assigneeId: SAM } },
          { kind: "note.create", payload: { body: "Review spec: counsel floated $40,000 to settle.", marked: "offer" } },
          { kind: "task.create", payload: { title: "Review spec: send the demand letter", assigneeId: DANA }, requiredRole: "attorney" },
        ],
      },
    });
    expect(made.status()).toBe(201);
    runUrl = `/workflows/runs/${((await made.json()) as { id: string }).id}`;
    const walled = await page.request.post("/api/workflows/runs", {
      data: { matter: RIDGEWAY_MATTER, title: "Walled run", items: [{ kind: "task.create", payload: { title: "Review spec: walled", assigneeId: DANA } }] },
    });
    walledUrl = `/workflows/runs/${((await walled.json()) as { id: string }).id}`;

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(runUrl);
    await expectHydrated(page.getByRole("button", { name: /^Approve: Review spec: request/ }));
    await expect(page.getByRole("heading", { level: 2, name: "After the call with the supplier's counsel" })).toBeVisible();
    await expect(page.getByText("4 of 4 still to decide. Nothing is saved until you approve it.")).toBeVisible();
    await expect(group(page, "To review").getByTestId("proposal")).toHaveCount(4);
    await expect(item(page, "request the delivery log")).toContainText("For Dana");
    await expect(item(page, "draft the reply")).toContainText("For Sam");
    await expect(item(page, "request the delivery log")).toContainText("due Mar 7, 2031");
    await expect(item(page, "request the delivery log")).toContainText("Nothing yet: this adds a new task.");
    await expect(item(page, "$40,000")).toContainText("Marked Offer: it stays on this matter.");
    await expect(item(page, "send the demand letter")).toContainText("An attorney approves");
    await expectAccessible(page);
    await shot(page, "review-01-to-review");

    // The same run in a second tab; both press Approve.
    const other = await context.newPage();
    await other.goto(runUrl);
    await expectHydrated(other.getByRole("button", { name: /^Approve: Review spec: request/ }));
    await Promise.all([
      page.getByRole("button", { name: /^Approve: Review spec: request/ }).click(),
      other.getByRole("button", { name: /^Approve: Review spec: request/ }).click(),
    ]);
    await expect(group(page, "Saved").getByTestId("proposal")).toHaveCount(1);
    await expect(group(other, "Saved").getByTestId("proposal")).toHaveCount(1);
    await expect(item(page, "request the delivery log")).toContainText("Saved as a task by Dana");
    await other.close();

    await page.goto("/clients/tasks");
    await expect(page.getByText("Review spec: request the delivery log")).toHaveCount(1);
  });

  test("an edit needs a decision again; a skip saves nothing; the attorney's one is hers to approve", async ({ page }) => {
    await page.goto(runUrl);
    await expectHydrated(page.getByRole("button", { name: /^Edit: Review spec: draft the reply/ }));
    await page.getByRole("button", { name: /^Edit: Review spec: draft the reply/ }).click();
    await page.getByLabel("Title").fill("");
    await page.getByRole("button", { name: "Save edit" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Give the task a title." })).toBeVisible();
    await page.getByLabel("Title").fill("Review spec: draft the reply to counsel");
    await page.getByRole("button", { name: "Save edit" }).click();
    await expect(item(page, "draft the reply to counsel")).toContainText("Edited. It needs a decision again.");
    await expect(item(page, "draft the reply to counsel")).toContainText("First proposed");
    await expect(item(page, "draft the reply to counsel")).toHaveAttribute("data-status", "pending");
    await expectAccessible(page);
    await shot(page, "review-02-edited");

    await page.getByRole("button", { name: /^Approve: Review spec: draft the reply to counsel/ }).click();
    await expect(group(page, "Saved").getByTestId("proposal")).toHaveCount(2);

    await page.getByRole("button", { name: /^Skip: Review spec: counsel floated/ }).click();
    await expect(group(page, "Skipped").getByTestId("proposal")).toHaveCount(1);
    await expect(item(page, "$40,000")).toContainText("Nothing was saved.");

    await page.getByRole("button", { name: /^Approve: Review spec: send the demand/ }).click();
    await expect(group(page, "Saved").getByTestId("proposal")).toHaveCount(3);
    await expect(page.getByText("Every change here has been decided.")).toBeVisible();
    await expect(page.getByText("Nothing left to review.")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "review-03-decided");

    const run = (await (await page.request.get(runUrl.replace("/workflows/runs/", "/api/workflows/runs/"))).json()) as { run: { proposals: { status: string; revision: number }[] } };
    expect(run.run.proposals.map((p) => [p.status, p.revision])).toEqual([
      ["applied", 1],
      ["applied", 2],
      ["skipped", 1],
      ["applied", 1],
    ]);
  });
});

test.describe("as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("can't decide the attorney's one, and finds nothing at a run about the walled matter", async ({ page }) => {
    const made = await page.request.post("/api/workflows/runs", {
      data: {
        matter: DISPUTE,
        title: "Priya's read of the file",
        items: [{ kind: "task.create", payload: { title: "Review spec: file the answer", assigneeId: DANA }, requiredRole: "attorney" }],
      },
    });
    const id = ((await made.json()) as { id: string }).id;
    await page.goto(`/workflows/runs/${id}`);
    await expectHydrated(page.getByRole("button", { name: /^Edit: Review spec: file the answer/ }));
    await expect(page.getByRole("button", { name: /^Approve: Review spec: file the answer/ })).toBeDisabled();
    await expect(page.getByText("An attorney decides this one. You can still edit it.")).toBeVisible();
    await shot(page, "review-04-priya");

    await page.goto(walledUrl);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    const proposals = await page.request.get(walledUrl.replace("/workflows/runs/", "/api/workflows/runs/"));
    expect(proposals.status()).toBe(404);
    expect((await page.request.post("/api/workflows/runs", { data: { matter: RIDGEWAY_MATTER, title: "x", items: [{ kind: "task.create", payload: { title: "x", assigneeId: PRIYA } }] } })).status()).toBe(404);
  });
});
