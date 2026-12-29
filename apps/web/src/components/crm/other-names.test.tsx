// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { OtherName } from "@/server/crm/other-names";
import { TooltipProvider } from "@/components/ui";

const addAlias = vi.fn();
const removeAlias = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/actions", () => ({ addAlias, removeAlias }));
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const { OtherNames } = await import("./other-names");

/** "Also known as" on a client's and a contact's record. Every name is invented. */
const HARBOR = { kind: "client" as const, id: "00000000-0000-4000-8000-0000000004f1", name: "Marlowe Freight LLC" };
const NAMES: OtherName[] = [
  { id: "00000000-0000-4000-8000-0000000004a1", alias: "Marlowe Shipping" },
  { id: "00000000-0000-4000-8000-0000000004a2", alias: "MF Logistics" },
];

let root: Root;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  addAlias.mockReset().mockResolvedValue({ ok: true });
  removeAlias.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (names: OtherName[], readOnly = false) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <dl>
          <OtherNames of={HARBOR} names={names} readOnly={readOnly} />
        </dl>
      </TooltipProvider>,
    ),
  );
const pencil = () => host.querySelector<HTMLButtonElement>('[aria-label="Edit other names"]');
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const field = () => dialog()!.querySelector<HTMLInputElement>('[aria-label="Another name"]')!;
const says = (role: "status" | "alert") => dialog()!.querySelector(`[role="${role}"]`)?.textContent ?? null;
const enter = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
async function type(value: string) {
  await enter(value);
  await act(async () => field().form!.requestSubmit());
}

describe("what else a client or a contact goes by", () => {
  it("is listed among what's known about them, and says None when there's nothing", () => {
    render(NAMES);
    expect(host.textContent).toBe("Also known asMarlowe Shipping, MF Logistics");
    render([]);
    expect(host.querySelector("dd")!.textContent).toContain("None");
  });

  it("can't be changed on a deleted record", () => {
    render(NAMES, true);
    expect(host.textContent).toContain("Marlowe Shipping, MF Logistics");
    expect(pencil()).toBeNull();
  });

  it("is added to from the pencil, for this record, and says why when it can't be", async () => {
    render([]);
    await click(pencil()!);
    expect(dialog()!.textContent).toContain("Other names for Marlowe Freight LLC. Conflict searches use them too.");
    await type("  Marlowe Shipping ");
    expect(addAlias).toHaveBeenCalledWith({ kind: "client", target: HARBOR.id, alias: "Marlowe Shipping" });
    expect(dialog()!.querySelector("input")!.value).toBe("");
    addAlias.mockResolvedValue({ ok: false, reason: "taken" });
    await type("Marlowe Freight LLC");
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe("That's already one of its names.");
    expect(dialog()!.querySelector("input")!.value).toBe("Marlowe Freight LLC");
  });

  it("opens from a click on the names too, and lets one be removed", async () => {
    render(NAMES);
    await click(host.querySelector("dd > div")!);
    await click(dialog()!.querySelector('[aria-label="Remove MF Logistics"]')!);
    expect(removeAlias).toHaveBeenCalledWith(NAMES[1]!.id);
    expect(says("status")).toBe("Removed MF Logistics");
    expect(document.activeElement).toBe(field());
  });

  it("opens with the keyboard in the field, so that the next key takes no name off", async () => {
    render(NAMES);
    await click(pencil()!);
    expect(document.activeElement).toBe(field());
  });

  it("says what was added, and keeps the next name when it's being typed already", async () => {
    let saved = () => {};
    addAlias.mockReturnValue(new Promise((resolve) => (saved = () => resolve({ ok: true }))));
    render(NAMES);
    await click(pencil()!);
    await type("Marlowe Haulage");
    await enter("Marlowe Fr");
    await act(async () => saved());
    expect(says("status")).toBe("Added Marlowe Haulage");
    expect(field().value).toBe("Marlowe Fr");
  });

  it("says a refusal once: not under the next change, nor when it's opened again", async () => {
    addAlias.mockResolvedValue({ ok: false, reason: "taken" });
    render(NAMES);
    await click(pencil()!);
    await type("Marlowe Shipping");
    expect(says("alert")).toBe("That's already one of its names.");
    await click(dialog()!.querySelector('[aria-label="Remove MF Logistics"]')!);
    expect(says("alert")).toBeNull();
    await type("Marlowe Shipping");
    await click([...dialog()!.querySelectorAll("button")].find((b) => b.textContent === "Done")!);
    await click(pencil()!);
    expect([says("alert"), says("status"), field().value]).toEqual([null, "", ""]);
  });
});
