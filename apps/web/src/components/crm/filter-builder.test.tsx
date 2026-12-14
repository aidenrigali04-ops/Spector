// @vitest-environment jsdom
import type { Condition, FilterProperty } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { AdvancedFilters } from "./filter-builder";

/*
 * Advanced filters with a condition on a property the list no longer offers (an archived one): the address
 * keeps it, so it works again once the property is restored, and the sheet neither shows it nor counts it.
 */

const COURT: FilterProperty = { key: "properties.court", label: "Court", type: "text" };
const HIDDEN: Condition = { property: "properties.fax", op: "known" };
const SDNY: Condition = { property: "properties.court", op: "is", value: "SDNY" };
const CHOICES = { members: [], practices: [], segments: [] };

let container: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function show(groups: Condition[][], onChange = vi.fn()) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <TooltipProvider>
        <AdvancedFilters properties={[COURT]} groups={groups} onChange={onChange} choices={CHOICES} />
      </TooltipProvider>,
    ),
  );
  return onChange;
}

const button = (name: RegExp) =>
  [...document.querySelectorAll("button")].find((b) => name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));

describe("Advanced filters with a condition the list doesn't offer", () => {
  it("counts only the conditions it shows", () => {
    show([[SDNY, HIDDEN]]);
    expect(button(/^Advanced filters/)?.textContent).toBe("Advanced filters (1)");
  });

  it("keeps the hidden condition when another one changes", () => {
    const onChange = show([[SDNY, HIDDEN]]);
    act(() => button(/^Advanced filters/)!.click());
    act(() => button(/^Remove Court condition$/)!.click());
    expect(onChange).toHaveBeenLastCalledWith([[HIDDEN]]);
  });

  it("doesn't start a group with 'and' when the hidden condition comes first", () => {
    show([[HIDDEN, SDNY]]);
    act(() => button(/^Advanced filters/)!.click());
    const group = document.querySelector('[role="dialog"] section');
    expect(group?.textContent).toContain("Court");
    expect([...group!.querySelectorAll("p")].map((p) => p.textContent)).not.toContain("and");
  });

  it("draws no card for a group whose only conditions are hidden, and numbers the others as shown", () => {
    show([[HIDDEN], [SDNY]]);
    act(() => button(/^Advanced filters/)!.click());
    const titles = [...document.querySelectorAll('[role="dialog"] section h3')].map((h) => h.textContent);
    expect(titles).toEqual(["Group 1"]);
    // No "or" between a drawn group and one that isn't.
    expect([...document.querySelectorAll('[role="dialog"] span')].some((s) => s.textContent === "or")).toBe(false);
  });

  it("says when hidden conditions take room in a group, so the 10-condition cap is plain", () => {
    show([[...Array.from({ length: 9 }, () => SDNY), HIDDEN]]);
    act(() => button(/^Advanced filters/)!.click());
    const group = document.querySelector('[role="dialog"] section')!;
    expect(group.textContent).toContain("1 more condition is on an archived property and filters nothing.");
    expect(button(/^Add condition$/)).toBeUndefined();
  });

  it("isn't stuck when every group is hidden and no group can be added: it says so and offers Clear all", () => {
    const onChange = show(Array.from({ length: 5 }, () => [HIDDEN]));
    act(() => button(/^Advanced filters/)!.click());
    const sheet = document.querySelector('[role="dialog"]')!;
    expect(sheet.querySelectorAll("section")).toHaveLength(0);
    expect(sheet.textContent).toContain("The conditions here are on archived properties and filter nothing.");
    expect(button(/^Add group$/)).toBeUndefined();
    act(() => button(/^Clear all$/)!.click());
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
