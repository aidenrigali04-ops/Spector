// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { initComposer, composerReducer } from "@/lib/composer-state";
import {
  Composer,
  composerPlaceholder,
  DOCUMENT_PLACEHOLDER,
  MATTER_PLACEHOLDER,
  PLACEHOLDER,
  STOP_ANSWER_LABEL,
  type ComposerChat,
} from "./composer";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

function mount(chat: ComposerChat) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Composer onStart={async () => true} starting={false} running={false} onStop={() => undefined} chat={chat} />
      </TooltipProvider>,
    ),
  );
  return host;
}

describe("the composer's send button", () => {
  it("becomes a stop button while an answer is written, and stops it", () => {
    const onStopAnswer = vi.fn();
    const el = mount({ onAsk: async () => true, answering: true, onStopAnswer });
    expect(el.querySelector('button[type="submit"]')).toBeNull();
    const stop = el.querySelector<HTMLButtonElement>(`button[aria-label="${STOP_ANSWER_LABEL}"]`)!;
    expect(stop).not.toBeNull();
    act(() => stop.click());
    expect(onStopAnswer).toHaveBeenCalledOnce();
  });

  it("is the send button again once the answer is done", () => {
    const el = mount({ onAsk: async () => true, answering: false, onStopAnswer: () => undefined });
    expect(el.querySelector('button[type="submit"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="stop-answer"]')).toBeNull();
  });
});

describe("the composer's placeholder", () => {
  it("says what the next question is about", () => {
    const base = initComposer("quick");
    expect(composerPlaceholder(base, false)).toBe(PLACEHOLDER);
    expect(composerPlaceholder(base, true)).toBe("Ask anything about your matters, clients or the law…");
    const matter = composerReducer(base, { type: "setMatter", matter: { id: "m1", name: "Bellhaven", locked: true } });
    expect(composerPlaceholder(matter, true)).toBe(MATTER_PLACEHOLDER);
    const doc = composerReducer(matter, { type: "attachDocument", document: { name: "brief.pdf", text: "x" } });
    expect(composerPlaceholder(doc, true)).toBe(DOCUMENT_PLACEHOLDER);
    // Another tab says what it needs, whatever is attached.
    expect(composerPlaceholder({ ...doc, tab: "research" }, true)).toMatch(/^What should Spector research\?/);
  });

  it("shows on the input inside a matter chat", () => {
    const el = mount({ onAsk: async () => true, matter: { id: "m1", name: "Bellhaven", locked: true } });
    expect(el.querySelector("textarea")!.placeholder).toBe(MATTER_PLACEHOLDER);
  });
});

describe("motion", () => {
  const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../app/(paper)/globals.css"), "utf8");
  it("stays between 120 and 200ms, and reduced motion turns it off", () => {
    for (const [, ms] of css.matchAll(/--dur[a-z-]*:\s*(\d+)ms/g)) {
      expect(Number(ms)).toBeGreaterThanOrEqual(120);
      expect(Number(ms)).toBeLessThanOrEqual(200);
    }
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/transition-duration: 0\.01ms !important/);
    expect(reduced).toMatch(/\.stream-caret/);
    // The press scale only applies when motion is allowed.
    expect(css).toMatch(/@utility press \{\s*@media \(prefers-reduced-motion: no-preference\)/);
  });
});
