// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const correctPageText = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({ correctPageText: (...a: unknown[]) => correctPageText(...a), comparePageWithImage: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { PageReading } = await import("./page-reading");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
let host: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const show = (revision: number, text: string) =>
  act(() => root!.render(<PageReading pageId="p1" pageNo={4} revision={revision} text={text} span={null} comparisons={[]} corrections={[]} timeZone="America/New_York" />));
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!;
function type(box: HTMLInputElement | HTMLTextAreaElement, text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")!.set!.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("correcting a page's text", () => {
  it("is saved for the text the correction was begun on, when a colleague's has come to the screen meanwhile", async () => {
    correctPageText.mockResolvedValue({ ok: false, message: "This page's text was corrected after you opened it." });
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    show(1, "Torn rnuscle.");
    act(() => button("Correct the text").click());
    type(host.querySelector("textarea")!, "Torn muscle.");
    show(2, "Torn rnuscle, left shoulder.");
    expect(host.querySelector("textarea")!.value).toBe("Torn muscle.");
    type(host.querySelector("input")!, "Misread letters");
    await act(async () => button("Save").click());
    // The database answers that it's out of date, so nothing the colleague wrote is lost.
    expect(correctPageText).toHaveBeenCalledWith({ pageId: "p1", revision: 1, text: "Torn muscle.", reason: "Misread letters" });
    expect(host.textContent).toContain("corrected after you opened it");
  });
});
