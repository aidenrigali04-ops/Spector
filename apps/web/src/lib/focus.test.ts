import { describe, expect, it, vi } from "vitest";
import { focusFirst, START_FOCUS_IDS } from "./focus";

const doc = (present: string[]) => {
  const els = new Map(present.map((id) => [id, { focus: vi.fn() }]));
  return { doc: { getElementById: (id: string) => (els.get(id) as unknown as HTMLElement) ?? null }, els };
};

describe("focusFirst", () => {
  it("lands on the panel heading after a check starts", () => {
    const { doc: d, els } = doc(["live-panel-title", "document-card"]);
    expect(focusFirst(d)).toBe("live-panel-title");
    expect(els.get("live-panel-title")!.focus).toHaveBeenCalled();
    expect(els.get("document-card")!.focus).not.toHaveBeenCalled();
  });

  it("falls back to the document card when the panel isn't there", () => {
    const { doc: d, els } = doc(["document-card"]);
    expect(focusFirst(d)).toBe("document-card");
    expect(els.get("document-card")!.focus).toHaveBeenCalled();
  });

  it("says so when there is nothing to focus", () => {
    expect(focusFirst(doc([]).doc)).toBeNull();
  });

  it("prefers the panel heading, then the card", () => {
    expect(START_FOCUS_IDS).toEqual(["live-panel-title", "document-card"]);
  });
});
