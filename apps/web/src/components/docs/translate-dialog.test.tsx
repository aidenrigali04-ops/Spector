// @vitest-environment jsdom
import type { DocTranslating, TranslatedPiece } from "@spector/core/docs";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { TranslateDialog } from "./translate-dialog";

/* Translate document's dialog: a part at a time, stopped and gone on with, and the new document made once it's whole. */

type Props = ComponentProps<typeof TranslateDialog>;
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onMade = vi.fn();
const onOpenChange = vi.fn();
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const show = (over: Partial<Props> = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <TranslateDialog open onOpenChange={onOpenChange} docId="d1" title="Dock lease" language={null} wanted={null} settle={async () => null} onMade={onMade} {...over} />
      </TooltipProvider>,
    ),
  );
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const click = (name: string) => act(async () => (button(name) ?? expect.fail(`no button “${name}”`)).click());
const said = () => document.querySelector("[role=dialog]")!.textContent!;
const name = () => document.querySelector<HTMLInputElement>("input")!;
const sent = () => fetched.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as Record<string, unknown>);

const piece = (n: number, over: Partial<TranslatedPiece> = {}): TranslatedPiece => ({ n, bits: [{ text: `Parte ${n}`, look: 0 }], ...over });
const TERMS = [{ term: "Tenant", as: "Arrendatario" }];
const part = (translating: Partial<DocTranslating> = {}, of = 2) => Response.json({ translating: { status: "translated", pieces: [piece(0)], terms: TERMS, ...translating }, of, revision: 4 });
const comes = (...replies: Response[]) => replies.forEach((r) => fetched.mockResolvedValueOnce(r));

describe("Translate document", () => {
  it("translates each part with the terms before it, then makes the document under the name they gave", async () => {
    await show();
    expect(name().value).toBe("Dock lease (Spanish)");
    comes(part(), part({ pieces: [piece(1), piece(2, { bits: [], left: true })] }), Response.json({ id: "new1" }));
    await click("Translate");
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(Array(3).fill("/api/docs/d1/translate"));
    expect(sent()).toEqual([
      { step: "part", language: "es", at: 0 },
      { step: "part", language: "es", at: 1, revision: 4, terms: TERMS },
      { step: "make", language: "es", title: "Dock lease (Spanish)", revision: 4, pieces: [piece(0), piece(1), piece(2, { bits: [], left: true })] },
    ]);
    expect(onMade).toHaveBeenCalledExactlyOnceWith("new1", "Translated into Spanish. One paragraph couldn't be, and is as it was.");
  });

  it("starts in the language they named, and in English for a document that isn't", async () => {
    await show({ wanted: "vi" });
    expect(name().value).toBe("Dock lease (Vietnamese)");
    // Its letters aren't in the PDF's fonts.
    expect(said()).toContain("Spector's PDF download can't show Vietnamese yet, so download it as Word.");
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await show({ language: { id: "es", name: "Spanish", pdf: true } });
    expect(name().value).toBe("Dock lease (English)");
    expect(said()).not.toContain("PDF");
  });

  it("stops where they say, makes nothing, and goes on from there", async () => {
    await show();
    comes(part());
    fetched.mockImplementationOnce((_, init) => new Promise((_done, fail) => init.signal!.addEventListener("abort", () => fail(new DOMException("Aborted", "AbortError")))));
    await click("Translate");
    expect(said()).toContain("Translating part 2 of 2…");
    expect(name().disabled).toBe(true);
    await click("Stop");
    expect(said()).toContain("Stopped. 1 of 2 parts are done.");
    expect(onMade).not.toHaveBeenCalled();
    comes(part({ pieces: [piece(1)] }), Response.json({ id: "new1" }));
    await click("Continue");
    expect(sent().slice(2).map((b) => [b.step, b.at])).toEqual([["part", 1], ["make", undefined]]);
    expect(onMade).toHaveBeenCalledExactlyOnceWith("new1", "Translated into Spanish.");
  });

  it("tries a part again, or leaves it as it is", async () => {
    await show();
    comes(part(), part({ status: "unusable" } as DocTranslating));
    await click("Translate");
    expect(said()).toContain("Part 2 of 2");
    expect(said()).toContain("Spector couldn't translate this part.");
    comes(part({ status: "refused" } as DocTranslating));
    await click("Try again");
    comes(Response.json({ id: "new1" }));
    await click("Leave it as it is");
    expect(sent().map((b) => [b.step, b.at])).toEqual([["part", 0], ["part", 1], ["part", 1], ["make", undefined]]);
    expect(sent().at(-1)!.pieces).toEqual([piece(0)]);
  });

  it("offers nothing to leave in a document of one part, and begins again once it changed", async () => {
    await show();
    comes(part({ status: "unusable" } as DocTranslating, 1));
    await click("Translate");
    expect(button("Leave it as it is")).toBeUndefined();
    comes(Response.json({ error: "This document changed while it was being translated.", again: true }, { status: 409 }), part({}, 1), Response.json({ id: "new1" }));
    await click("Try again");
    expect(said()).toContain("This document changed while it was being translated.");
    await click("Try again");
    expect(sent().at(-2)).toEqual({ step: "part", language: "es", at: 0 });
    expect(onMade).toHaveBeenCalledOnce();
  });

  it("only makes it again when that's what failed", async () => {
    await show();
    comes(part({}, 1));
    fetched.mockRejectedValueOnce(new TypeError("offline"));
    await click("Translate");
    expect(said()).toContain("Couldn't reach Spector.");
    comes(Response.json({ id: "new1" }));
    await click("Try again");
    expect(sent().map((b) => b.step)).toEqual(["part", "make", "make"]);
    expect(onMade).toHaveBeenCalledOnce();
  });

  it("asks for nothing while what's typed can't be saved, and says when there's nothing to translate", async () => {
    await show({ settle: async () => "Your latest changes aren't saved." });
    await click("Translate");
    expect(said()).toContain("Your latest changes aren't saved.");
    expect(fetched).not.toHaveBeenCalled();
    await show();
    comes(part({ status: "same" } as DocTranslating, 1));
    await click("Try again");
    expect(said()).toContain("This document reads in Spanish already, so there's nothing to translate.");
    expect(sent().map((b) => b.step)).toEqual(["part"]);
  });

  it("stops when it's closed", async () => {
    await show();
    let signal: AbortSignal | null = null;
    fetched.mockImplementationOnce((_, init) => new Promise(() => void (signal = init.signal!)));
    await click("Translate");
    await act(async () => void document.querySelector("[role=dialog]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(signal!.aborted).toBe(true);
  });
});
