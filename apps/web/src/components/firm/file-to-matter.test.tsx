// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FILE_NOT_YOURS_COPY } from "@/lib/check-filing";

const fileCheckAction = vi.fn();
const filingTargets = vi.fn();
vi.mock("@/app/(paper)/(app)/checks/actions", () => ({
  fileCheckAction: (...args: unknown[]) => fileCheckAction(...args),
  filingTargets: () => filingTargets(),
}));

const { FileToMatter } = await import("./file-to-matter");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  fileCheckAction.mockReset();
  filingTargets.mockReset();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

function mount(ui: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const DISPUTE = {
  id: "m-dispute",
  name: "Bellhaven contract dispute",
  clientName: "Bellhaven Marine Supply Inc.",
};
const LEASE = { id: "m-lease", name: "Harbor lease renewal", clientName: "Harbor Holdings" };

describe("File to a matter", () => {
  it("lists only the matters the server says are readable, as matter · client, and files once", async () => {
    filingTargets.mockResolvedValue([DISPUTE, LEASE]);
    fileCheckAction.mockResolvedValue({ ok: true, matter: { id: DISPUTE.id, name: DISPUTE.name } });
    mount(<FileToMatter checkId="run_1" matter={null} canFile />);
    // When the announcement fills, the dialog (which hides everything else from assistive tech) must be gone.
    const status = document.querySelector('[role="status"]')!;
    // Radix hides the rest of the page while the dialog is open: the text must arrive after it has closed.
    const atClose: string[] = [];
    let wasOpen = false;
    new MutationObserver(() => {
      const open = dialog() !== null;
      if (wasOpen && !open) atClose.push(status.textContent ?? "");
      wasOpen = open;
    }).observe(document.body, { childList: true, subtree: true });
    act(() => button("File to a matter")!.click());
    await flush();
    const d = dialog()!;
    expect(d.textContent).toContain("File this check to a matter");
    const select = d.querySelector("select")!;
    expect(d.querySelector(`label[for="${select.id}"]`)!.textContent).toBe("Matter");
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Bellhaven contract dispute · Bellhaven Marine Supply Inc.",
      "Harbor lease renewal · Harbor Holdings",
    ]);
    expect(button("Cancel", d)).toBeDefined();
    act(() => button("File", d)!.click());
    act(() => button("File", d)?.click());
    await flush();
    expect(fileCheckAction).toHaveBeenCalledExactlyOnceWith("run_1", DISPUTE.id);
    expect(dialog()).toBeNull();
    const link = [...document.querySelectorAll("a")].find(
      (a) => a.textContent === "Filed to Bellhaven contract dispute",
    )!;
    expect(link.getAttribute("href")).toBe("/matters/m-dispute");
    expect(button("Move")).toBeDefined();
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(status.textContent).toBe("Filed to Bellhaven contract dispute");
    expect(atClose).toEqual([""]);
    expect(status.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("moves a filed check with its own title, preselecting nothing it is already on", async () => {
    filingTargets.mockResolvedValue([DISPUTE, LEASE]);
    fileCheckAction.mockResolvedValue({ ok: true, matter: { id: LEASE.id, name: LEASE.name } });
    mount(<FileToMatter checkId="run_1" matter={{ id: DISPUTE.id, name: DISPUTE.name }} canFile />);
    expect(button("File to a matter")).toBeUndefined();
    act(() => button("Move")!.click());
    await flush();
    const d = dialog()!;
    expect(d.textContent).toContain("Move this check to another matter");
    const select = d.querySelector("select")!;
    act(() => {
      select.value = LEASE.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => button("File", d)!.click());
    await flush();
    expect(fileCheckAction).toHaveBeenCalledExactlyOnceWith("run_1", LEASE.id);
    expect(document.body.textContent).toContain("Filed to Harbor lease renewal");
  });

  it("with no readable matters says so and links to New matter; nothing is filed", async () => {
    filingTargets.mockResolvedValue([]);
    mount(<FileToMatter checkId="run_1" matter={null} canFile />);
    act(() => button("File to a matter")!.click());
    await flush();
    const d = dialog()!;
    expect(d.textContent).toContain("No matters yet.");
    expect(
      [...d.querySelectorAll("a")]
        .find((a) => a.textContent === "New matter")!
        .getAttribute("href"),
    ).toBe("/matters/new");
    expect(d.querySelector("select")).toBeNull();
    expect(button("File", d)).toBeUndefined();
    expect(fileCheckAction).not.toHaveBeenCalled();
  });

  it("keeps the dialog open with the server's reason", async () => {
    filingTargets.mockResolvedValue([DISPUTE]);
    fileCheckAction.mockResolvedValue({ ok: false, error: FILE_NOT_YOURS_COPY });
    mount(<FileToMatter checkId="run_1" matter={null} canFile />);
    act(() => button("File to a matter")!.click());
    await flush();
    act(() => button("File", dialog()!)!.click());
    await flush();
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(FILE_NOT_YOURS_COPY);
  });

  it("on a colleague's check shows where it is filed, and offers no File or Move", () => {
    mount(
      <FileToMatter
        checkId="run_1"
        matter={{ id: DISPUTE.id, name: DISPUTE.name }}
        canFile={false}
      />,
    );
    expect(document.body.textContent).toContain("Filed to Bellhaven contract dispute");
    expect(button("Move")).toBeUndefined();
    act(() =>
      root!.render(<FileToMatter key="unfiled" checkId="run_1" matter={null} canFile={false} />),
    );
    expect(document.body.textContent).toBe("");
    expect(filingTargets).not.toHaveBeenCalled();
  });
});
