// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const typeInPage = vi.fn();
const refresh = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({ typeInPage: (...a: unknown[]) => typeInPage(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { TypeInPage } = await import("./type-in-page");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const show = (over: Partial<React.ComponentProps<typeof TypeInPage>> = {}) => act(() => root.render(<TypeInPage pageId="p1" pageNo={3} revision={1} unread against="image" {...over} />));
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!;
const box = () => host.querySelector("textarea")!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("typing in a page nobody could read", () => {
  it("saves what was typed for the page as it was opened, and says how it's marked, once the page has its text", async () => {
    typeInPage.mockResolvedValue({ ok: true });
    show();
    act(() => button("Type in what it says").click());
    expect(host.querySelector("label")!.textContent).toContain("What page 3 says");
    expect(host.textContent).toContain("Copy the words from the page image. Wherever they're quoted, it says a person typed them. Your name and the date are kept.");
    expect(button("Save the text").disabled).toBe(true);
    type("  ");
    expect(button("Save the text").disabled).toBe(true);
    type("Filed under seal.");
    await act(async () => button("Save the text").click());
    expect(typeInPage).toHaveBeenCalledExactlyOnceWith({ pageId: "p1", revision: 1, text: "Filed under seal." });
    expect(refresh).toHaveBeenCalledOnce();
    show({ unread: false, revision: 2 });
    const said = host.querySelector<HTMLElement>("[role=status]")!;
    expect(said.textContent).toBe("Saved. Search, chat and reviews now use this text, and say that a person typed it.");
    expect(document.activeElement).toBe(said);
  });

  it("keeps what was typed when it can't be saved, and when it's canceled and opened again", async () => {
    typeInPage.mockResolvedValue({ ok: false, message: "This page got its text after you opened it." });
    show({ against: "original" });
    act(() => button("Type in what it says").click());
    expect(host.textContent).toContain("Copy the words from the original.");
    type("Filed under seal.");
    await act(async () => button("Save the text").click());
    expect(host.querySelector("[role=alert]")!.textContent).toBe("This page got its text after you opened it.");
    expect(box().value).toBe("Filed under seal.");
    expect(refresh).not.toHaveBeenCalled();
    act(() => button("Cancel").click());
    expect(document.activeElement).toBe(button("Type in what it says"));
    act(() => button("Type in what it says").click());
    expect(box().value).toBe("Filed under seal.");
  });

  it("isn't offered on a page that has its text", () => {
    show({ unread: false });
    expect(host.textContent).toBe("");
  });
});
