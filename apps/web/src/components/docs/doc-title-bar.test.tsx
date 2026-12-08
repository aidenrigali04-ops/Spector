// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { DocTitleBar } from "./doc-title-bar";

/* What the title bar says when a save fails: a long document has its own message, and no Retry, which would get the same refusal. */

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

const FILING = { kind: "client", id: "c1", label: "Bellhaven", text: "Bellhaven" } as const;

function mount(props: { status: "error" | "saved"; tooLarge?: boolean }) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <DocTitleBar
          title="Brief"
          onRenameEnd={() => {}}
          starred={false}
          filing={FILING as never}
          onOpenFiling={() => {}}
          onRetry={vi.fn()}
          {...props}
        />
      </TooltipProvider>,
    ),
  );
  return document.querySelector('[aria-label="Document status"]')!.textContent ?? "";
}

describe("the title bar's save state", () => {
  it("says a document that is too long to save, with no Retry", () => {
    const text = mount({ status: "error", tooLarge: true });
    expect(text).toContain("This document is too long to save");
    expect(text).not.toContain("Retry");
  });

  it("says Couldn't save, with Retry, for any other failure", () => {
    const text = mount({ status: "error" });
    expect(text).toContain("Couldn't save.");
    expect(text).toContain("Retry");
    expect(text).not.toContain("too long");
  });
});
