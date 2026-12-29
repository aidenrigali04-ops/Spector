// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataQuality } from "@/server/crm/data-quality";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";

/*
 * The data quality list (Task 33c): Accept, Accept all with Undo, a value changed since the list was read, Add
 * role, Mark as Former, Dismiss with Undo, and choosing between Spector's and HubSpot's. The reader and the dismissals are tested in
 * clients/data-quality.test.ts; the rules in @spector/core.
 */

const saveProperty = vi.hoisted(() => vi.fn());
const dismissIssue = vi.hoisted(() => vi.fn());
const undoDismissIssue = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({ saveProperty }));
vi.mock("@/app/(paper)/(app)/clients/data-quality-actions", () => ({ dismissIssue, undoDismissIssue }));
const search = vi.hoisted(() => ({ now: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams(search.now) }));

const { DataQualityList } = await import("./data-quality");

const HARBOR = "00000000-0000-4000-8000-0000000000d1";
const JORDAN = "00000000-0000-4000-8000-0000000000d2";
const QUARRY = "00000000-0000-4000-8000-0000000000d3";

const DATA: DataQuality = {
  formatting: [
    { object: "client", id: HARBOR, name: "harbor & reed llp", property: "name", from: "harbor & reed llp", to: "Harbor & Reed LLP", rules: ["capitals"] },
    { object: "client", id: HARBOR, name: "harbor & reed llp", property: "email", from: "Office@HarborReed.example", to: "office@harborreed.example", rules: ["email_case"] },
    { object: "person", id: JORDAN, name: "JORDAN  park", property: "first_name", from: "JORDAN  ", to: "Jordan", rules: ["spacing", "capitals"] },
  ],
  roles: [{ id: JORDAN, name: "JORDAN park", title: "Controller", client: { id: HARBOR, name: "harbor & reed llp" } }],
  stale: [
    {
      id: QUARRY,
      name: "Quarry Lane",
      status: "client",
      lastActivityAt: null,
      createdAt: "2025-06-01T15:00:00+00:00",
      since: "2025-06-01T15:00:00+00:00",
      reason: "quiet",
    },
  ],
  hubspot: null,
  limited: { formatting: false, roles: false, stale: false, hubspot: false },
};

const notify = vi.fn();
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

async function show(data: DataQuality = DATA) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>
          <DataQualityList data={data} now="2026-12-13T15:00:00.000Z" timeZone="America/New_York" />
        </TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
}
const text = () => document.body.textContent ?? "";
const buttons = (name: string) => [...document.querySelectorAll<HTMLElement>("button, [role=menuitem], [role=tab]")].filter((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const button = (name: string) => buttons(name)[0]!;
const click = (el: HTMLElement) => act(async () => el.click());
const tab = (name: string) =>
  act(async () => {
    const el = [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((t) => t.textContent?.startsWith(name))!;
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  });
const rows = () => [...document.querySelectorAll("[role=tabpanel] tbody tr")].map((r) => r.textContent);
const lastUndo = async () => {
  const options = notify.mock.calls.at(-1)![1];
  let done = false;
  await act(async () => {
    done = await options.undo.run();
  });
  return done;
};

describe("the data quality list: formatting", () => {
  it("shows each fix with its record, what it is now and what it would be, and counts each tab", async () => {
    await show();
    expect([...document.querySelectorAll("[role=tab]")].map((t) => t.textContent)).toEqual(["Formatting3", "Missing roles1", "Stale records1"]);
    expect(rows()[0]).toContain("harbor & reed llp");
    expect(rows()[0]).toContain("Name");
    expect(rows()[0]).toContain("Harbor & Reed LLP");
    expect(rows()[2]).toContain("Spacing and capitals");
    expect(document.querySelector(`a[href="/clients/people/${JORDAN}"]`)?.textContent).toBe("JORDAN  park");
  });

  it("saves a fix as an edit, takes the row out, and Undo puts the value back", async () => {
    saveProperty.mockResolvedValue({ ok: true, value: "office@harborreed.example" });
    await show();
    await click(button("Accept the Email fix for harbor & reed llp"));
    expect(saveProperty).toHaveBeenCalledWith({ object: "client", id: HARBOR, property: "email", expected: "Office@HarborReed.example", value: "office@harborreed.example" });
    expect(rows().some((r) => r?.includes("Office@HarborReed.example"))).toBe(false);
    expect(notify.mock.calls.at(-1)![0]).toBe("Fixed the email on harbor & reed llp");

    saveProperty.mockResolvedValue({ ok: true, value: "Office@HarborReed.example" });
    expect(await lastUndo()).toBe(true);
    expect(saveProperty).toHaveBeenLastCalledWith({ object: "client", id: HARBOR, property: "email", expected: "office@harborreed.example", value: "Office@HarborReed.example" });
    expect(rows().some((r) => r?.includes("Office@HarborReed.example"))).toBe(true);
  });

  it("accepts every fix at once, says how many, and Undo puts back each one", async () => {
    saveProperty.mockImplementation(async (input: { value: unknown }) => ({ ok: true, value: input.value }));
    await show();
    await click(button("Accept all"));
    expect(saveProperty).toHaveBeenCalledTimes(3);
    expect(text()).toContain("Nothing to fix");
    expect(notify.mock.calls.at(-1)![0]).toBe("Fixed 3 values");
    expect(await lastUndo()).toBe(true);
    expect(saveProperty).toHaveBeenCalledTimes(6);
    expect(rows()).toHaveLength(3);
  });

  it("says when a value changed since the list was read, and reads the list again", async () => {
    saveProperty.mockResolvedValue({ ok: false, reason: "changed", value: "Desk@HarborReed.example", by: "Sam Reyes", at: null });
    await show();
    await click(button("Accept the Email fix for harbor & reed llp"));
    expect(notify).toHaveBeenCalledWith("Sam Reyes changed the email on harbor & reed llp since this list was read.", { tone: "danger" });
    expect(refresh).toHaveBeenCalled();
  });

  it("dismisses a fix for the firm, and Undo brings it back", async () => {
    dismissIssue.mockResolvedValue({ ok: true });
    undoDismissIssue.mockResolvedValue({ ok: true });
    await show();
    await click(button("Dismiss the Name fix for harbor & reed llp"));
    const issue = { object: "client", id: HARBOR, issue: "format:name", value: "harbor & reed llp" };
    expect(dismissIssue).toHaveBeenCalledWith(issue);
    expect(rows()).toHaveLength(2);
    expect(await lastUndo()).toBe(true);
    expect(undoDismissIssue).toHaveBeenCalledWith(issue);
    expect(rows()).toHaveLength(3);
  });

  it("renames a client everywhere in the list once its name is fixed, and back on Undo", async () => {
    saveProperty.mockResolvedValueOnce({ ok: true, value: "Harbor & Reed LLP" }).mockResolvedValueOnce({ ok: true, value: "harbor & reed llp" });
    await show();
    await click(button("Accept the Name fix for harbor & reed llp"));
    expect(rows()[0]).toContain("Harbor & Reed LLP");
    expect(buttons("Accept the Email fix for Harbor & Reed LLP")).toHaveLength(1);
    await tab("Missing roles");
    expect(rows()[0]).toContain("Harbor & Reed LLP");
    expect(await lastUndo()).toBe(true);
    expect(rows()[0]).toContain("harbor & reed llp");
    await tab("Formatting");
    expect(rows().map((r) => r!.startsWith("harbor & reed llp"))).toEqual([true, true, false]);
  });

  it("renames a person as their first and last names are fixed", async () => {
    saveProperty.mockImplementation(async (input: { value: unknown }) => ({ ok: true, value: input.value }));
    await show({
      ...DATA,
      formatting: [
        { object: "person", id: JORDAN, name: "JORDAN park", property: "first_name", from: "JORDAN", to: "Jordan", rules: ["capitals"] },
        { object: "person", id: JORDAN, name: "JORDAN park", property: "last_name", from: "park", to: "Park", rules: ["capitals"] },
      ],
    });
    await click(button("Accept the First name fix for JORDAN park"));
    expect(rows()[0]).toContain("Jordan park");
    await click(button("Accept the Last name fix for Jordan park"));
    await tab("Missing roles");
    expect(rows()[0]).toContain("Jordan Park");
    expect(buttons("Add role for Jordan Park")).toHaveLength(1);
  });
});

describe("the data quality list: missing roles and stale records", () => {
  it("adds a role to a person and takes them off the list", async () => {
    saveProperty.mockResolvedValue({ ok: true, value: ["billing_contact"] });
    await show();
    await tab("Missing roles");
    await act(async () => button("Add role for JORDAN park").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    await click(button("Billing contact"));
    expect(saveProperty).toHaveBeenCalledWith({ object: "person", id: JORDAN, property: "client_roles", expected: [], value: ["billing_contact"] });
    expect(text()).toContain("Everyone at a client has a role");
    expect(notify.mock.calls.at(-1)![0]).toBe("JORDAN park is now Billing contact at harbor & reed llp");
  });

  it("marks a quiet client as Former, saying why it was listed", async () => {
    saveProperty.mockResolvedValue({ ok: true, value: "former" });
    await show();
    await tab("Stale records");
    expect(rows()[0]).toContain("No open matter and no activity in a year");
    expect(rows()[0]).toContain("Never, added Jun 1, 2025");
    await click(button("Mark Quarry Lane as Former"));
    expect(saveProperty).toHaveBeenCalledWith({ object: "client", id: QUARRY, property: "status", expected: "client", value: "former" });
    expect(text()).toContain("No quiet clients");
  });

  it("keeps a quiet client listed no longer once dismissed, against when it was last active", async () => {
    dismissIssue.mockResolvedValue({ ok: true });
    await show();
    await tab("Stale records");
    await click(button("Dismiss Quarry Lane"));
    expect(dismissIssue).toHaveBeenCalledWith({ object: "client", id: QUARRY, issue: "stale", value: "2025-06-01T15:00:00+00:00" });
  });
});

describe("the data quality list: what differs from HubSpot", () => {
  const HUBSPOT: DataQuality = {
    ...DATA,
    hubspot: [
      { object: "client", id: HARBOR, name: "harbor & reed llp", property: "phone", label: "Phone", from: "(555) 010-0142", to: "555-010-0199", ours: "(555) 010-0142", theirs: "555-010-0199" },
      { object: "client", id: QUARRY, name: "Quarry Lane", property: "properties.nps", label: "NPS score", from: null, to: 9, ours: null, theirs: "9" },
      { object: "person", id: JORDAN, name: "JORDAN park", property: "title", label: "Job title", from: "Controller", to: "CFO", ours: "Controller", theirs: "CFO" },
    ],
  };
  const tabs = () => [...document.querySelectorAll("[role=tab]")].map((t) => t.textContent);
  afterEach(() => {
    search.now = "";
  });

  it("isn't mentioned where nothing came from HubSpot, whatever the address says", async () => {
    search.now = "show=hubspot";
    await show();
    expect(tabs()).toHaveLength(3);
    expect(rows()).toHaveLength(3);
    expect(text()).not.toContain("HubSpot");
  });

  it("opens from a link, with what each of them has", async () => {
    search.now = "show=hubspot";
    await show(HUBSPOT);
    expect(tabs().at(-1)).toBe("HubSpot3");
    expect(document.querySelector("[role=tab][data-state=active]")?.textContent).toBe("HubSpot3");
    for (const said of ["Phone", "(555) 010-0142", "555-010-0199"]) expect(rows()[0]).toContain(said);
    expect(rows()[1]).toContain("Empty");
    await tab("Formatting");
    expect(rows()[0]).toContain("Harbor & Reed LLP");
  });

  it("saves HubSpot's as an edit, and Undo puts Spector's back", async () => {
    saveProperty.mockImplementation(async (input: { value: unknown }) => ({ ok: true, value: input.value }));
    await show(HUBSPOT);
    await tab("HubSpot");
    await click(button("Use HubSpot's for the NPS score on Quarry Lane"));
    expect(saveProperty).toHaveBeenLastCalledWith({ object: "client", id: QUARRY, property: "properties.nps", expected: null, value: 9 });
    expect(rows()).toHaveLength(2);
    expect(notify.mock.calls.at(-1)![0]).toBe("Took HubSpot's for the NPS score on Quarry Lane");
    expect(await lastUndo()).toBe(true);
    expect(saveProperty).toHaveBeenLastCalledWith({ object: "client", id: QUARRY, property: "properties.nps", expected: 9, value: null });
    expect(rows()[1]).toContain("Quarry Lane");
  });

  it("keeps Spector's against the value each has, with Undo", async () => {
    dismissIssue.mockResolvedValue({ ok: true });
    undoDismissIssue.mockResolvedValue({ ok: true });
    await show(HUBSPOT);
    await tab("HubSpot");
    await click(button("Keep Spector's for the phone on harbor & reed llp"));
    const issue = { object: "client", id: HARBOR, issue: "hubspot:phone", value: { ours: "(555) 010-0142", theirs: "555-010-0199" } };
    expect(dismissIssue).toHaveBeenCalledWith(issue);
    expect([saveProperty.mock.calls.length, rows().length]).toEqual([0, 2]);
    expect(await lastUndo()).toBe(true);
    expect(undoDismissIssue).toHaveBeenCalledWith(issue);
    expect(rows()).toHaveLength(3);
  });

  it("takes HubSpot's for all, and says which weren't saved", async () => {
    saveProperty.mockImplementation(async (input: { property: string; value: unknown }) =>
      input.property === "phone" ? { ok: false, reason: "changed", value: "1", by: null, at: null } : input.property === "title" ? { ok: false, reason: "invalid", message: "No." } : { ok: true, value: input.value },
    );
    await show(HUBSPOT);
    await tab("HubSpot");
    await click(button("Use HubSpot's for all"));
    expect(notify.mock.calls.at(-1)![0]).toBe("Took HubSpot's for 1 detail. 1 changed since this list was read and was left as it was. 1 couldn't be saved.");
    expect(refresh).toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
    expect(await lastUndo()).toBe(true);
    expect(rows()).toHaveLength(3);
  });
});
