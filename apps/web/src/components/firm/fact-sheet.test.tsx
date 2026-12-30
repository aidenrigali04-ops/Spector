// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  FACT_CONFLICT_COPY,
  FACT_FAILED_COPY,
  FACT_LABEL_HELP,
  FACT_NEEDS_SOURCE_COPY,
  FACT_REASON_REQUIRED,
  FACT_SHEET_EMPTY_COPY,
  FACT_VALUE_REQUIRED,
  SOURCE_FAILED_COPY,
  SOURCE_NO_RECORDS,
  SOURCE_UNREAD_COPY,
  SOURCE_VERIFIED_NOTE,
} from "@/lib/fact-sheet-copy";

const addFactAction = vi.fn();
const correctFactAction = vi.fn();
const classifyFactAction = vi.fn();
const retireFactAction = vi.fn();
const factSourceRecords = vi.fn();
const factSourcePages = vi.fn();
const factSourceText = vi.fn();
const linkFactSource = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({
  addFactAction: (...a: unknown[]) => addFactAction(...a),
  correctFactAction: (...a: unknown[]) => correctFactAction(...a),
  classifyFactAction: (...a: unknown[]) => classifyFactAction(...a),
  retireFactAction: (...a: unknown[]) => retireFactAction(...a),
  factSourceRecords: (...a: unknown[]) => factSourceRecords(...a),
  factSourcePages: (...a: unknown[]) => factSourcePages(...a),
  factSourceText: (...a: unknown[]) => factSourceText(...a),
  linkFactSource: (...a: unknown[]) => linkFactSource(...a),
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
  for (const f of [addFactAction, correctFactAction, classifyFactAction, retireFactAction, factSourceRecords, factSourcePages, factSourceText, linkFactSource]) f.mockReset();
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
  record: null,
  keepsSource: true,
  versionId: "v-1",
  classification: "unresolved" as const,
  history: [],
};
const PARTY = {
  id: "f-2",
  kind: "party" as const,
  label: "Buyer",
  value: "Ridgeway Holdings",
  sourceQuote: null,
  record: null,
  keepsSource: false,
  versionId: "v-9",
  classification: "client_reported" as const,
  history: [],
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

  it("lists each fact's label and value, with Edit and a named Retire, never Delete; a quote is labelled as quoted when approved", () => {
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
    expect(items[0]!.querySelector('button[aria-label="Retire Court"]')!.textContent?.trim()).toBe(
      "Retire",
    );
    expect(items[1]!.querySelector('button[aria-label="Retire Buyer"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain("Delete");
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
      classification: "unresolved",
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

  const retire = async (label: string, reason = "Wrong court") => {
    act(() => document.querySelector<HTMLButtonElement>(`button[aria-label="Retire ${label}"]`)!.click());
    const form = document.querySelector<HTMLFormElement>(`form[aria-label="Retire ${label}"]`)!;
    type(labelled("Reason for the change", form), reason);
    await submit(form);
  };

  it("Edit opens the fact in place and saves it with its version and a reason; Retire sends its id, never a delete", async () => {
    correctFactAction.mockResolvedValue(undefined);
    retireFactAction.mockResolvedValue(undefined);
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    const item = document.querySelector("ul > li")!;
    expect(item.textContent).toContain("Court · Unresolved");
    act(() => button("Edit", item)!.click());
    const label = labelled("Label", item) as HTMLInputElement;
    expect(label.value).toBe("Court");
    expect((labelled("Type", item) as HTMLSelectElement).value).toBe("court");
    type(labelled("Value", item), "E.D.N.Y.");
    type(labelled("Reason for the change", item), "Case was transferred");
    await submit(label.form!);
    expect(correctFactAction).toHaveBeenCalledOnce();
    expect(Object.fromEntries(correctFactAction.mock.calls[0]![1] as FormData)).toEqual({
      factId: "f-1",
      matterId: MATTER,
      expectedVersion: "v-1",
      reason: "Case was transferred",
      kind: "court",
      label: "Court",
      value: "E.D.N.Y.",
    });
    await flush();
    expect(button("Edit", document.querySelector("ul > li")!)).toBeDefined();

    await retire("Court");
    expect(Object.fromEntries(retireFactAction.mock.calls[0]![1] as FormData)).toEqual({
      factId: "f-1",
      matterId: MATTER,
      expectedVersion: "v-1",
      retired: "true",
      reason: "Wrong court",
    });
  });

  it("after a conflict the open form still names the version it was opened on, so saving again can't overwrite the other change", async () => {
    correctFactAction.mockResolvedValue({ error: FACT_CONFLICT_COPY });
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    act(() => button("Edit", document.querySelector("ul > li")!)!.click());
    const form = () => document.querySelector<HTMLFormElement>('form[aria-label="Edit Court"]')!;
    type(labelled("Reason for the change", form()), "Transferred");
    await submit(form());
    // The page refreshes with the other person's version.
    act(() => root!.render(<FactSheet matterId={MATTER} facts={[{ ...COURT, value: "D.N.J.", versionId: "v-2" }]} />));
    await submit(form());
    expect(correctFactAction.mock.calls.map((c) => (c[1] as FormData).get("expectedVersion"))).toEqual(["v-1", "v-1"]);
    expect(form().querySelector('[role="alert"]') ?? document.querySelector('ul > li [role="alert"]')).not.toBeNull();
    // Cancel, and the row shows their version; opening it again starts from there.
    act(() => button("Cancel", document.querySelector("ul > li")!)!.click());
    expect(document.querySelector("ul > li")!.textContent).toContain("D.N.J.");
    act(() => button("Edit", document.querySelector("ul > li")!)!.click());
    expect(form().querySelector<HTMLInputElement>('input[name="expectedVersion"]')!.value).toBe("v-2");
  });

  it("Change basis offers the four labels with what each means, and shows why a fact can't be verified", async () => {
    classifyFactAction.mockResolvedValue({ error: FACT_NEEDS_SOURCE_COPY });
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Change basis: Court"]')!.click());
    const form = document.querySelector<HTMLFormElement>('form[aria-label="Change basis: Court"]')!;
    const pick = labelled("Basis", form) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["Verified fact", "Client-reported", "Attorney interpretation", "Unresolved"]);
    type(pick, "verified");
    expect(document.getElementById(pick.getAttribute("aria-describedby")!)!.textContent).toBe(FACT_LABEL_HELP.verified);
    type(labelled("Reason for the change", form), "Checked the docket");
    await submit(form);
    expect(Object.fromEntries(classifyFactAction.mock.calls[0]![1] as FormData)).toMatchObject({ expectedVersion: "v-1", classification: "verified", reason: "Checked the docket" });
    expect(document.querySelector("ul > li")!.querySelector('[role="alert"]')!.textContent).toBe(FACT_NEEDS_SOURCE_COPY);
  });

  it("a new fact can't be added as verified, and a missing reason is said under its field", async () => {
    correctFactAction.mockResolvedValue({ error: FACT_REASON_REQUIRED, field: "reason" });
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    const add = document.querySelector<HTMLFormElement>('form[aria-label="Add a fact"]')!;
    expect([...(labelled("Basis", add) as HTMLSelectElement).options].map((o) => o.value)).toEqual(["client_reported", "attorney_interpretation", "unresolved"]);
    const item = document.querySelector("ul > li")!;
    act(() => button("Edit", item)!.click());
    await submit((labelled("Label", item) as HTMLInputElement).form!);
    const reason = labelled("Reason for the change", item);
    expect(reason.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(reason.getAttribute("aria-describedby")!)!.textContent).toBe(FACT_REASON_REQUIRED);
  });

  it("shows each fact's history, and retired facts apart with Restore", async () => {
    retireFactAction.mockResolvedValue(undefined);
    const history = [
      { id: "v-0", cause: "created" as const, byName: "Sam Reyes", when: "Mar 1, 2026", reason: null, label: "Court", value: "S.D.N.Y.", classification: "client_reported" as const, source: null },
      { id: "v-1", cause: "corrected" as const, byName: "Dana Okafor", when: "Mar 19, 2026", reason: "Case was transferred", label: "Court", value: "E.D.N.Y.", classification: "unresolved" as const, source: null },
    ];
    mount(<FactSheet matterId={MATTER} facts={[{ ...COURT, history }]} retired={[{ ...PARTY, history: [] }]} />);
    const lines = [...document.querySelectorAll("ul > li")[0]!.querySelectorAll("details li")].map((l) => l.textContent);
    expect(lines).toEqual([
      "Corrected by Dana Okafor on Mar 19, 2026Court: E.D.N.Y.Reason: Case was transferred",
      "Added by Sam Reyes on Mar 1, 2026 as Client-reportedCourt: S.D.N.Y.",
    ]);
    act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Restore Buyer"]')!.click());
    const form = document.querySelector<HTMLFormElement>('form[aria-label="Restore Buyer"]')!;
    type(labelled("Reason for the change", form), "Retired by mistake");
    await submit(form);
    expect(Object.fromEntries(retireFactAction.mock.calls[0]![1] as FormData)).toMatchObject({ factId: "f-2", retired: "false", reason: "Retired by mistake" });
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Restored to the fact sheet");
  });

  it("a thrown action (the network dropped) shows the failed copy in place, never the page's error", async () => {
    addFactAction.mockRejectedValue(new TypeError("Failed to fetch"));
    retireFactAction.mockRejectedValue(new TypeError("Failed to fetch"));
    mount(<FactSheet matterId={MATTER} facts={[COURT]} />);
    type(labelled("Label"), "Lease ends");
    type(labelled("Value"), "31 March 2027");
    await submit(labelled("Label").form!);
    expect([...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent)).toEqual([
      FACT_FAILED_COPY,
    ]);
    expect((labelled("Label") as HTMLInputElement).value).toBe("Lease ends");
    await retire("Court");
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

  it("after Retire, focus goes to the next fact's Edit (else Label) and the change is announced; Save is announced", async () => {
    retireFactAction.mockResolvedValue(undefined);
    correctFactAction.mockResolvedValue(undefined);
    mount(<FactSheet matterId={MATTER} facts={[COURT, PARTY]} />);
    await retire("Court");
    expect(document.querySelector('[role="status"]')!.textContent).toBe(
      "Retired from the fact sheet",
    );
    // The page revalidates and the row is gone.
    act(() => root!.render(<FactSheet matterId={MATTER} facts={[PARTY]} />));
    await flush();
    expect(document.activeElement).toBe(button("Edit", document.querySelector("ul > li")!));

    await retire("Buyer");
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

describe("a source for a typed-in fact", () => {
  const LINKED = {
    ...PARTY,
    sourceQuote: "Buyer is Ridgeway Holdings, claim CLM\u00ad00123",
    record: { label: "Deed.pdf, p. 2 (printed SMITH 000123)", href: "/matters/m/records/r?p=2&s=0-5&r=1#passage", typed: false, note: null, at: { fileId: "r-2", pageNo: 2 } },
  };
  const PAGES = [
    { id: "p-1", pageNo: 1, printedPage: null, typed: false },
    { id: "p-2", pageNo: 2, printedPage: "SMITH 000123", typed: true },
  ];
  const TEXTS: Record<number, string> = { 1: "Cover sheet.", 2: "The buyer is Ridgeway Holdings." };
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const passageBox = () => labelled("Passage", dialog()) as HTMLTextAreaElement;
  const open = async (name: string) => {
    act(() => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!.click());
    await flush();
    await flush();
  };
  const select = (words: string) =>
    act(() => {
      const box = passageBox();
      const at = box.value.indexOf(words);
      box.setSelectionRange(at, at + words.length);
      box.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Shift" }));
    });
  const answers = (records = [{ id: "r-2", name: "Deed.pdf" }]) => {
    factSourceRecords.mockResolvedValue({ ok: true, found: records });
    factSourcePages.mockResolvedValue({ ok: true, found: PAGES });
    factSourceText.mockImplementation(async (_file: string, no: number) => ({ ok: true, found: { id: `p-${no}`, text: TEXTS[no] } }));
  };

  it("is offered on a fact that was typed in, and not on one that came with its source, nor to somebody who can only look", () => {
    mount(<FactSheet matterId={MATTER} facts={[COURT, PARTY]} />);
    expect(document.querySelector('button[aria-label="Add source: Buyer"]')).not.toBeNull();
    expect(document.querySelector('button[aria-label="Add source: Court"]')).toBeNull();
    act(() => root!.render(<FactSheet matterId={MATTER} facts={[PARTY, LINKED]} readOnly />));
    expect(document.querySelector('button[aria-label*="source"]')).toBeNull();
    // What it rests on is there for them all the same.
    expect(document.querySelector("a")!.textContent).toBe("Deed.pdf, p. 2 (printed SMITH 000123)");
  });

  it("links the words selected on a page, with the version the dialog was opened on", async () => {
    answers();
    linkFactSource.mockResolvedValue({ ok: true });
    mount(<FactSheet matterId={MATTER} facts={[PARTY]} />);
    await open("Add source: Buyer");
    // The matter has one record, so it's open already, on its first page.
    expect(factSourceRecords).toHaveBeenCalledWith(MATTER);
    expect(factSourcePages).toHaveBeenCalledWith("r-2");
    expect(passageBox().value).toBe("Cover sheet.");
    const save = button("Link passage", dialog())!;
    expect(save.disabled).toBe(true);
    select("Cover");
    expect(dialog().textContent).toContain("Selected: “Cover”");
    expect(save.disabled).toBe(false);
    // Somebody else changes the fact meanwhile: it still goes with the version that was opened.
    act(() => root!.render(<FactSheet matterId={MATTER} facts={[{ ...PARTY, versionId: "v-10" }]} />));
    act(() => save.click());
    await flush();
    expect(linkFactSource).toHaveBeenCalledWith({ matterId: MATTER, factId: "f-2", expectedVersion: "v-9", passage: { pageId: "p-1", start: 0, end: 5, quote: "Cover" } });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect([...document.querySelectorAll('[role="status"]')].at(-1)!.textContent).toBe("Source linked to the fact");
  });

  it("stays open and says why when it's refused, and when the connection drops", async () => {
    answers();
    linkFactSource.mockResolvedValueOnce({ ok: false, error: FACT_CONFLICT_COPY }).mockRejectedValueOnce(new Error("offline"));
    mount(<FactSheet matterId={MATTER} facts={[PARTY]} />);
    await open("Add source: Buyer");
    select("sheet");
    for (const said of [FACT_CONFLICT_COPY, SOURCE_FAILED_COPY]) {
      act(() => button("Link passage", dialog())!.click());
      await flush();
      expect(dialog().querySelector('[role="alert"]')!.textContent).toBe(said);
    }
  });

  it("asks which record when there are several, and says so when there are none or they can't be read", async () => {
    answers([{ id: "r-1", name: "Lease.pdf" }, { id: "r-2", name: "Deed.pdf" }]);
    mount(<FactSheet matterId={MATTER} facts={[PARTY]} />);
    await open("Add source: Buyer");
    expect(dialog().textContent).toContain("Choose a record");
    expect(factSourcePages).not.toHaveBeenCalled();
    act(() => button("Cancel", dialog())!.click());
    factSourceRecords.mockResolvedValue({ ok: true, found: [] });
    await open("Add source: Buyer");
    expect(dialog().textContent).toContain(SOURCE_NO_RECORDS);
    act(() => button("Cancel", dialog())!.click());
    factSourceRecords.mockRejectedValue(new Error("offline"));
    await open("Add source: Buyer");
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe(SOURCE_UNREAD_COPY);
  });

  it("shows the passage it's linked to, and what a reader should know of it", () => {
    mount(<FactSheet matterId={MATTER} facts={[{ ...LINKED, record: { ...LINKED.record, typed: true, note: "This record was removed from the matter." } }]} />);
    const item = document.querySelector("ul > li")!;
    expect(item.querySelector("a")!.getAttribute("href")).toBe("/matters/m/records/r?p=2&s=0-5&r=1#passage");
    expect(item.textContent).toContain("Source: Deed.pdf, p. 2 (printed SMITH 000123), typed by a person");
    // The hyphen that a line broke is shown, as everywhere a record is quoted.
    expect(item.textContent).toContain("“Buyer is Ridgeway Holdings, claim CLM-00123”");
    expect(item.textContent).toContain("This record was removed from the matter.");
    expect(item.textContent).not.toContain("Quoted when approved");
  });

  it("starts from the page it's linked to, warns when the fact is verified, and can be taken off", async () => {
    answers();
    linkFactSource.mockResolvedValue({ ok: true });
    mount(<FactSheet matterId={MATTER} facts={[{ ...LINKED, classification: "verified" }]} />);
    await open("Change source: Buyer");
    expect(passageBox().value).toBe(TEXTS[2]);
    expect(dialog().textContent).toContain(SOURCE_VERIFIED_NOTE);
    act(() => button("Take the source off", dialog())!.click());
    await flush();
    expect(linkFactSource).toHaveBeenCalledWith({ matterId: MATTER, factId: "f-2", expectedVersion: "v-9", passage: null });
    expect([...document.querySelectorAll('[role="status"]')].at(-1)!.textContent).toBe("Source taken off the fact");
  });

  it("says in the history which passage was linked", () => {
    const v = { byName: "Sam Reyes", when: "Mar 1, 2026", reason: null, label: "Buyer", value: "Ridgeway Holdings", classification: "unresolved" as const };
    mount(
      <FactSheet
        matterId={MATTER}
        facts={[{ ...PARTY, history: [{ ...v, id: "1", cause: "created", source: null }, { ...v, id: "2", cause: "sourced", source: "Deed.pdf, p. 2" }, { ...v, id: "3", cause: "unsourced", source: null }] }]}
      />,
    );
    expect([...document.querySelectorAll("details li")].map((l) => l.textContent)).toEqual([
      "Source taken off by Sam Reyes on Mar 1, 2026",
      "Source linked by Sam Reyes on Mar 1, 2026Deed.pdf, p. 2",
      "Added by Sam Reyes on Mar 1, 2026 as UnresolvedBuyer: Ridgeway Holdings",
    ]);
  });
});
