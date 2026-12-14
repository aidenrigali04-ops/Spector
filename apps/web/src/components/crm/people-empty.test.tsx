// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

/* People with no one yet: the list fills from clients' records, or from a spreadsheet (Task 32). */

vi.mock("@/app/(paper)/(app)/clients/import-actions", () => ({ loadImportSetup: vi.fn(), undoImport: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));

const { PeopleEmpty } = await import("./people-index");

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

describe("People with no one yet", () => {
  it("offers Import beside the way people join from a client", () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root!.render(<PeopleEmpty firmHasNoOne query={{} as never} onClear={() => {}} />));
    expect(container.textContent).toContain("No people yet");
    expect(container.textContent).toContain("from a spreadsheet");
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toContain("Import");
  });
});
