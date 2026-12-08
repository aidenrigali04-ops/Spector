// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  FACT_FAILED_COPY,
  FACT_SHEET_EMPTY_COPY,
  FACT_VALUE_REQUIRED,
} from "@/lib/fact-sheet-copy";

const addFactAction = vi.fn();
const updateFactAction = vi.fn();
const deleteFactAction = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({
  addFactAction: (...a: unknown[]) => addFactAction(...a),
  updateFactAction: (...a: unknown[]) => updateFactAction(...a),
  deleteFactAction: (...a: unknown[]) => deleteFactAction(...a),
}));

const { FactSheet } = await import("./fact-sheet");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  for (const f of [addFactAction, updateFactAction, deleteFactAction]) f.mockReset();
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (t: string, within: ParentNode = document) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);
const labelled = (t: string, within: ParentNode = document) => {
  const label = [...within.querySelectorAll("label")].find((l) => l.textContent?.trim() === t)!;
  return within.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    `#${CSS.escape(label.htmlFor)}`,
  )!;
};
const type = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) =>
  act(() => {
    const proto = Object.getPrototypeOf(el) as object;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
const submit = async (form: HTMLFormElement) => {
  await act(async () => {
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
  });
};

const MATTER = "5eed0000-0000-4000-8000-00000000a001";
const COURT = {
  id: "f-1",
  kind: "court" as const,
  label: "Court",
  value: "S.D.N.Y.",
  sourceQuote: "filed in the Southern District of New York",
};
const PARTY = {
  id: "f-2",
  kind: "party" as const,
  label: "Buyer",
  value: "Ridgeway Holdings",
  sourceQuote: null,
};

describe("the fact sheet", () => {
  it("is the section headed Fact sheet, and says exactly this when empty", () => {
    mount(<FactSheet matterId={MATTER} facts={[]} />);
    expect(document.querySelector("h2")!.textContent).toBe("Fact sheet");
    expect(document.body.textContent).toContain(FACT_SHEET_EMPTY_COPY);
    expect(FACT_SHEET_EMPTY_COPY).toBe(
      "No facts yet. Spector suggests facts from documents you ask about.",
    );
  });

  it("lists each fact's label and value, with Edit and a named Delete; a quote is labelled as quoted when approved", () => {
    mount(<FactSheet matterId={MATTER} facts={[COURT, PARTY]} />);
    expect(document.body.textContent).not.toContain(FACT_SHEET_EMPTY_COPY);
    const items = [...document.querySelectorAll("ul > li")];
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("Court");
    expect(items[0]!.textContent).toContain("S.D.N.Y.");
    expect(items[0]!.textContent).toContain("Quoted when approved");
    expect(items[0]!.textContent).toContain("filed in the Southern District of New York");
    expect(items[1]!.textContent).not.toContain("Quoted when approved");
    expect(button("Edit", items[0]!)).toBeDefined();
    expect(items[0]!.querySelector('button[aria-label="Delete Court"]')!.textContent?.trim()).toBe(
      "Delete",
    );
    expect(items[1]!.querySelector('button[aria-label="Delete Buyer"]')).not.toBeNull();
  });

  it("Add a fact has Label, Value and a Type select with the six kinds, and sends them", async () => {
    addFactAction.mockResolvedValue(undefined);
    mount(<FactSheet matterId={MATTER} facts={[]} />);
    expect(document.body.textContent).toContain("Add a fact");
    const kind = labelled("Type") as HTMLSelectElement;
    expect(kind.tagName).toBe("SELECT");
    expect([...kind.options].map((o) => o.textContent)).toEqual([
      "Party",
      "Court",
      "Jurisdiction",
      "Key date",
      "Position",
      "Other",
    ]);
    type(labelled("Label"), "Lease ends");
    type(labelled("Value"), "31 March 2027");
    type(kind, "key_date");
    await submit(labelled("Label").form!);
    expect(addFactAction).toHaveBeenCalledOnce();
    const data = addFactAction.mock.calls[0]![1] as FormData;
    expect(Object.fromEntries(data)).toEqual({
      matterId: MATTER,
      kind: "key_date",
      label: "Lease ends",
      value: "31 March 2027",
    });
  });

  it("shows a field's error under it", async () => {
    addFactAction.mockResolvedValue({ error: FACT_VALUE_REQUIRED, field: "value" });
    mount(<FactSheet matterId={MATTER} facts={[]} />);
    type(labelled("Label"), "Lease ends");
    await submit(labelled("Label").form!);
    const value = labelled("Value");
    expect(value.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(value.getAttribute("aria-describedby")!)!.textContent).toBe(
      FACT_VALUE_REQUIRED,
    );
  });

  it("Edit opens the fact in place and saves it; Delete sends its id", async () => {
    updateFactAction.mockResolvedValue(undefined);
    deleteFactAction.mockResolvedValue(undefined);
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    const item = document.querySelector("ul > li")!;
    act(() => button("Edit", item)!.click());
    const label = labelled("Label", item) as HTMLInputElement;
    expect(label.value).toBe("Court");
    expect((labelled("Type", item) as HTMLSelectElement).value).toBe("court");
    type(labelled("Value", item), "E.D.N.Y.");
    await submit(label.form!);
    expect(updateFactAction).toHaveBeenCalledOnce();
    expect(Object.fromEntries(updateFactAction.mock.calls[0]![1] as FormData)).toEqual({
      factId: "f-1",
      matterId: MATTER,
      kind: "court",
      label: "Court",
      value: "E.D.N.Y.",
    });
    await flush();
    expect(button("Edit", document.querySelector("ul > li")!)).toBeDefined();

    await submit(
      document.querySelector<HTMLButtonElement>('button[aria-label="Delete Court"]')!.form!,
    );
    expect(Object.fromEntries(deleteFactAction.mock.calls[0]![1] as FormData)).toEqual({
      factId: "f-1",
      matterId: MATTER,
    });
  });

  it("a thrown action (the network dropped) shows the failed copy in place, never the page's error", async () => {
    addFactAction.mockRejectedValue(new TypeError("Failed to fetch"));
    deleteFactAction.mockRejectedValue(new TypeError("Failed to fetch"));
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    type(labelled("Label"), "Lease ends");
    type(labelled("Value"), "31 March 2027");
    await submit(labelled("Label").form!);
    expect([...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent)).toEqual([
      FACT_FAILED_COPY,
    ]);
    expect((labelled("Label") as HTMLInputElement).value).toBe("Lease ends");
    await submit(
      document.querySelector<HTMLButtonElement>('button[aria-label="Delete Court"]')!.form!,
    );
    expect(document.querySelector("ul > li")!.querySelector('[role="alert"]')!.textContent).toBe(
      FACT_FAILED_COPY,
    );
  });

  it("a double submit adds the fact once", async () => {
    let answer!: (v: undefined) => void;
    addFactAction.mockReturnValue(new Promise((r) => (answer = r)));
    mount(<FactSheet matterId={MATTER} facts={[]} />);
    type(labelled("Label"), "Lease ends");
    type(labelled("Value"), "31 March 2027");
    const form = labelled("Label").form!;
    await act(async () => {
      form.requestSubmit();
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      answer(undefined);
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(addFactAction).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Added to the fact sheet");
  });

  it("after Delete, focus goes to the next fact's Edit (else Label) and the change is announced; Save is announced", async () => {
    deleteFactAction.mockResolvedValue(undefined);
    updateFactAction.mockResolvedValue(undefined);
    mount(<FactSheet matterId={MATTER} facts={[COURT, PARTY]} />);
    await submit(
      document.querySelector<HTMLButtonElement>('button[aria-label="Delete Court"]')!.form!,
    );
    expect(document.querySelector('[role="status"]')!.textContent).toBe(
      "Removed from the fact sheet",
    );
    // The page revalidates and the row is gone.
    act(() => root!.render(<FactSheet matterId={MATTER} facts={[PARTY]} />));
    await flush();
    expect(document.activeElement).toBe(button("Edit", document.querySelector("ul > li")!));

    await submit(
      document.querySelector<HTMLButtonElement>('button[aria-label="Delete Buyer"]')!.form!,
    );
    act(() => root!.render(<FactSheet matterId={MATTER} facts={[]} />));
    await flush();
    expect(document.activeElement).toBe(labelled("Label"));

    act(() => root!.render(<FactSheet matterId={MATTER} facts={[COURT]} />));
    act(() => button("Edit")!.click());
    await submit(labelled("Label", document.querySelector("ul > li")!).form!);
    expect(document.querySelector('[role="status"]')!.textContent).toBe(
      "Changed on the fact sheet",
    );
  });
});
