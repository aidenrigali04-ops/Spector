import { expect, test, type Page } from "@playwright/test";
import { startOfDayBefore } from "@spector/core";
import { AUTH_STATE, expectAccessible, expectHydrated, indexRows, memberId } from "./support";

/*
 * Filters on any property, as HubSpot's: More adds a property as a chip beside the quick filters, and
 * Advanced filters holds groups joined by "or". What each test expects is worked out from the index
 * views directly, at Hale & Ortiz LLP. Every name is invented.
 */

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
/** "1–25 of 150": which rows are showing, out of how many match. */
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
const clientFilters = (page: Page) => page.getByRole("search", { name: "Filter clients" });
const shown = (n: number) => `1–${Math.min(n, 25)} of ${n}`;

/** Picks a property in More's list, then shows its editor. */
async function addMore(page: Page, bar: ReturnType<Page["getByRole"]>, search: string, property: string) {
  await bar.getByRole("button", { name: "More filters" }).click();
  const picker = page.getByRole("dialog", { name: "Add a filter" });
  await picker.getByRole("searchbox", { name: "Search properties" }).fill(search);
  await picker.getByRole("button", { name: property, exact: true }).click();
  return page.getByRole("dialog", { name: property });
}

test.describe("as Rachel Lee at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("Rachel's commercial clients with no activity in 30 days, built from filters", async ({ page }) => {
    const rachel = await memberId("rachel.lee@haleortiz.example");
    const since = startOfDayBefore(new Date(), 30, "America/New_York");
    const expected = (await indexRows("client_index", "id, responsible_id, practice_area, last_activity_at")).filter(
      (r) => r.responsible_id === rachel && r.practice_area === "Commercial" && typeof r.last_activity_at === "string" && new Date(r.last_activity_at) < since,
    ).length;
    expect(expected).toBeGreaterThan(0);

    await page.goto("/clients");
    const bar = clientFilters(page);
    await expectHydrated(bar.getByRole("button", { name: "More filters" }));
    await bar.getByRole("button", { name: "Attorney" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Rachel Lee" }).click();
    await page.keyboard.press("Escape");
    await bar.getByRole("button", { name: "Practice area" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Commercial" }).click();
    await page.keyboard.press("Escape");

    const editor = await addMore(page, bar, "activ", "Last activity");
    await editor.getByRole("combobox", { name: "Condition" }).click();
    await page.getByRole("option", { name: "is more than" }).click();
    await editor.getByRole("spinbutton", { name: "Days" }).fill("30");
    await expect.poll(() => param(page, "more")).toBe('[["last_activity_at","over_days",30]]');
    await expectAccessible(page);
    await page.keyboard.press("Escape");

    const chip = bar.getByRole("button", { name: "Last activity: more than 30 days ago" });
    await expect(chip).toBeFocused();
    await expect(range(page)).toHaveText(shown(expected));

    // The address is the state: a reload shows the same list, and Clear filters clears the chip too.
    await page.reload();
    await expect(range(page)).toHaveText(shown(expected));
    await bar.getByRole("button", { name: "Clear filters" }).click();
    await expect(range(page)).toHaveText("1–25 of 150");
    await expect(chip).toHaveCount(0);
    expect(param(page, "more")).toBeNull();
  });

  test("a chip changes in place, by keyboard, and Remove takes it away", async ({ page }) => {
    await page.goto(`/clients?more=${encodeURIComponent('[["source","contains","referral"]]')}`);
    const bar = clientFilters(page);
    const chip = bar.getByRole("button", { name: "Source: contains referral" });
    await expectHydrated(chip);
    const referred = (await indexRows("client_index", "source")).filter((r) => String(r.source ?? "").toLowerCase().includes("referral")).length;
    await expect(range(page)).toHaveText(shown(referred));

    await chip.focus();
    await page.keyboard.press("Enter");
    const editor = page.getByRole("dialog", { name: "Source" });
    const value = editor.getByRole("textbox", { name: "Value" });
    await expect(value).toBeFocused();
    await value.fill("Attorney referral");
    await expect.poll(() => param(page, "more")).toBe('[["source","contains","Attorney referral"]]');
    const attorney = (await indexRows("client_index", "source")).filter((r) => r.source === "Attorney referral").length;
    await expect(range(page)).toHaveText(shown(attorney));

    await editor.getByRole("button", { name: "Remove filter" }).click();
    await expect(range(page)).toHaveText("1–25 of 150");
    await expect(bar.getByRole("button", { name: /^Source/ })).toHaveCount(0);
    await expect(bar.getByRole("button", { name: "More filters" })).toBeFocused();
  });

  test("clients with an open litigation matter, or leads in Employment", async ({ page }) => {
    const rows = await indexRows("client_index", "id, status, practice_area, matter_kinds");
    const expected = rows.filter(
      (r) => (r.matter_kinds as string[]).includes("open|litigation") || (r.status === "lead" && r.practice_area === "Employment"),
    ).length;
    expect(expected).toBeGreaterThan(0);

    await page.goto("/clients");
    const bar = clientFilters(page);
    await expectHydrated(bar.getByRole("button", { name: "Advanced filters" }));
    await bar.getByRole("button", { name: "Advanced filters" }).click();
    const sheet = page.getByRole("dialog", { name: "Advanced filters" });
    const group = (n: number) => sheet.getByRole("region", { name: `Group ${n}` });
    const pick = async (property: string) => {
      await page.getByRole("dialog", { name: "Add a condition" }).getByRole("button", { name: property, exact: true }).click();
    };

    await group(1).getByRole("button", { name: "Add condition" }).click();
    await pick("Matters");
    await group(1).getByRole("checkbox", { name: "Open" }).click();
    await group(1).getByRole("checkbox", { name: "Litigation" }).click();

    await sheet.getByRole("button", { name: "Add group" }).click();
    await group(2).getByRole("button", { name: "Add condition" }).click();
    await pick("Status");
    await group(2).getByRole("checkbox", { name: "Lead" }).click();
    await group(2).getByRole("button", { name: "Add condition" }).click();
    await pick("Practice area");
    await group(2).getByRole("checkbox", { name: "Employment" }).click();
    await expect(sheet.getByText("or", { exact: true })).toBeVisible();
    await expect
      .poll(() => param(page, "adv"))
      .toBe('[[["matters","has",{"status":["open"],"practice":["Litigation"]}]],[["status","any",["lead"]],["practice_area","any",["Employment"]]]]');
    await expectAccessible(page);

    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(bar.getByRole("button", { name: "Advanced filters (3)" })).toBeFocused();
    await expect(range(page)).toHaveText(shown(expected));

    // Removing group 1's only condition leaves the leads in Employment.
    await bar.getByRole("button", { name: "Advanced filters (3)" }).click();
    await group(1).getByRole("button", { name: "Remove Matters condition" }).click();
    const leads = rows.filter((r) => r.status === "lead" && r.practice_area === "Employment").length;
    await expect.poll(() => param(page, "adv")).toBe('[[["status","any",["lead"]],["practice_area","any",["Employment"]]]]');
    await page.keyboard.press("Escape");
    await expect(range(page)).toHaveText(shown(leads));
  });

  test("people who are adverse parties on any matter", async ({ page }) => {
    const expected = (await indexRows("person_index", "party_roles")).filter((r) => (r.party_roles as string[]).includes("adverse_party")).length;
    expect(expected).toBeGreaterThan(0);

    await page.goto("/clients/people");
    const bar = page.getByRole("search", { name: "Filter people" });
    await expectHydrated(bar.getByRole("button", { name: "More filters" }));
    const editor = await addMore(page, bar, "roles", "Roles on matters");
    await editor.getByRole("checkbox", { name: "Adverse party" }).click();
    await expect.poll(() => param(page, "more")).toBe('[["party_roles","any",["adverse_party"]]]');
    await page.keyboard.press("Escape");
    await expect(bar.getByRole("button", { name: "Roles on matters: Adverse party" })).toBeVisible();
    await expect(range(page)).toHaveText(shown(expected));
  });

  test("a hostile value in the address finds nothing and breaks nothing", async ({ page }) => {
    const hostile = JSON.stringify([["name", "contains", 'a,b)"*%\\_']]);
    await page.goto(`/clients?more=${encodeURIComponent(hostile)}`);
    const bar = clientFilters(page);
    await expect(page.getByText("No clients match")).toBeVisible();
    await expect(bar.getByRole("button", { name: /^Name: contains a,b\)/ })).toBeVisible();

    // A tampered group and a 5,000-character value are dropped, so the whole firm shows.
    const long = JSON.stringify([["name", "contains", "x".repeat(5000)]]);
    await page.goto(`/clients?adv=${encodeURIComponent('[[["name","drop table"]]],{')}&more=${encodeURIComponent(long)}`);
    await expect(range(page)).toHaveText("1–25 of 150");
    await expect(bar.getByRole("button", { name: "Advanced filters", exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: /^Name:/ })).toHaveCount(0);
    await expectAccessible(page);
  });

  test("the board applies the filters", async ({ page }) => {
    const counts = new Map<string, number>();
    for (const r of await indexRows("matter_index", "intake_stage, fee_terms")) {
      if (r.fee_terms === "contingency") counts.set(r.intake_stage as string, (counts.get(r.intake_stage as string) ?? 0) + 1);
    }
    await page.goto(`/matters?layout=board&more=${encodeURIComponent('[["fee_terms","any",["contingency"]]]')}`);
    const board = page.getByRole("region", { name: /board$/ });
    await expect(board.getByRole("heading", { level: 2 })).toHaveText(
      ["New lead", "Consultation", "Conflicts", "Engagement", "Open", "Closed"].map((s) => `${s} ${counts.get(s) ?? 0}`),
    );
    await expect(page.getByRole("search", { name: "Filter matters" }).getByRole("button", { name: "Fee terms: Contingency" })).toBeVisible();
  });
});
