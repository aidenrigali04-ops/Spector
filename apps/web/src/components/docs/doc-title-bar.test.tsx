// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import type { SaveStatus } from "./doc-saves";
import { DocTitleBar, type LeaseNote } from "./doc-title-bar";

/*
 * What the title bar says when a save fails (a long document has its own message, and no Retry, which would get
 * the same refusal; offline; signed out), and who else is editing.
 */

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

function mount(props: { status: SaveStatus; tooLarge?: boolean; lease?: LeaseNote | null; assistant?: { open: boolean; onToggle: () => void } }) {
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

describe("the title bar's AI button", () => {
  const ai = () => document.querySelector<HTMLButtonElement>('button[aria-label^="AI:"]');

  it("is there where Spector answers, and says whether it's open", () => {
    const onToggle = vi.fn();
    mount({ status: "saved", assistant: { open: true, onToggle } });
    expect(ai()!.getAttribute("aria-pressed")).toBe("true");
    act(() => ai()!.click());
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("isn't drawn where it's off", () => {
    mount({ status: "saved" });
    expect(ai()).toBeNull();
  });
});

describe("the title bar while it can't save", () => {
  it("says Offline, with no Retry: it saves by itself when the connection is back", () => {
    const text = mount({ status: "offline" });
    expect(text).toContain("Offline");
    expect(text).not.toContain("Retry");
  });

  it("says You were signed out, with Sign in again in a new tab, so this tab keeps the text", () => {
    const text = mount({ status: "signed_out" });
    expect(text).toContain("You were signed out.");
    const link = document.querySelector<HTMLAnchorElement>('a[href="/sign-in"]')!;
    expect(link.textContent).toBe("Sign in again");
    expect(link.target).toBe("_blank");
  });
});

describe("the title bar's lease", () => {
  const editing = () => document.querySelector('[aria-label="Editing"]')?.textContent ?? "";
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === name);

  it("to a reader: who is editing, and Ask to edit; once asked, that it's asked", () => {
    const onAsk = vi.fn();
    mount({
      status: "saved",
      lease: { kind: "reader", holder: "Dana Okafor", asking: false, declined: false, onAsk },
    });
    expect(editing()).toContain("Dana Okafor is editing");
    act(() => button("Ask to edit")!.click());
    expect(onAsk).toHaveBeenCalledTimes(1);
    act(() => root!.unmount());
    root = undefined;
    document.body.innerHTML = "";
    mount({
      status: "saved",
      lease: { kind: "reader", holder: "Dana Okafor", asking: true, declined: false, onAsk },
    });
    expect(editing()).toContain("Asked to edit");
    expect(button("Ask to edit")).toBeUndefined();
  });

  it("to a reader whose ask was declined: still editing, and Ask again", () => {
    mount({
      status: "saved",
      lease: { kind: "reader", holder: null, asking: false, declined: true, onAsk: vi.fn() },
    });
    expect(editing()).toContain("Someone is still editing");
    expect(button("Ask again")).toBeDefined();
  });

  it("to the one editing: who asks, with Hand over and Keep editing", () => {
    const onHandOver = vi.fn();
    const onKeep = vi.fn();
    mount({
      status: "saved",
      lease: { kind: "asked", name: "Sam Reyes", busy: false, onHandOver, onKeep },
    });
    expect(editing()).toContain("Sam Reyes asks to edit");
    act(() => button("Hand over")!.click());
    act(() => button("Keep editing")!.click());
    expect(onHandOver).toHaveBeenCalledTimes(1);
    expect(onKeep).toHaveBeenCalledTimes(1);
  });
});
