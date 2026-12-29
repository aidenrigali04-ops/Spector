// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocFiling } from "./filing";

/*
 * Draft with AI on the Docs home. Where the feature is off, as on the live site, it says drafting arrives soon and
 * offers a blank page. Where it's on, it asks where to file the document and opens it with the draft beside it.
 */

const push = vi.fn();
const created = vi.fn();
const filing = vi.fn<(props: { open: boolean; title: string; onPick: (filing: DocFiling) => Promise<boolean> }) => null>(() => null);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../crm/record-index", () => ({ useIndexState: () => ({ query: { q: "" }, navigate: () => {} }) }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify: () => {} }) }));
vi.mock("./word-upload", () => ({ useWordUpload: () => ({ choose: () => {}, dialog: null }) }));
vi.mock("./template-strip", () => ({ TemplateStrip: ({ onDraft }: { onDraft: () => void }) => <button onClick={onDraft}>Draft with AI</button> }));
vi.mock("./template-gallery", () => ({ TemplateGallery: () => null }));
vi.mock("./file-under-dialog", () => ({ FileUnderDialog: filing }));
vi.mock("./file-calls", () => ({ createWithNotice: created }));

const { DocsHome } = await import("./docs-home");
const { keptDraft } = await import("./draft-keep");

let root: Root;
beforeAll(() => void ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true));
beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const start = async (drafts?: boolean) => {
  await act(async () =>
    root.render(
      <DocsHome viewerId="u1" templates={[]} mayApprove hasClients drafts={drafts}>
        {null}
      </DocsHome>,
    ),
  );
  await press("Draft with AI");
};
const press = (name: string) => act(async () => ([...document.querySelectorAll("button")].find((b) => b.textContent === name) ?? expect.fail(`no button “${name}”`)).click());
const dialog = () => document.querySelector('[role="dialog"]');
const CLIENT = { clientId: "c1", clientName: "Bellhaven", matterId: null } as unknown as DocFiling;

describe("Draft with AI on the Docs home", () => {
  it("says it arrives soon where it's off, and starts nothing with Spector", async () => {
    await start();
    expect(dialog()!.textContent).toContain("Drafting arrives soon; for now, start from a blank page or a template.");
    expect(filing.mock.lastCall![0].open).toBe(false);
    await press("Blank document");
    expect(dialog()).toBeNull();
    await vi.waitFor(() => expect(filing.mock.lastCall![0]).toMatchObject({ open: true, title: "New document" }));
    created.mockResolvedValue("d1");
    await act(async () => void (await filing.mock.lastCall![0].onPick(CLIENT)));
    expect(push).toHaveBeenCalledWith("/docs/d1");
    expect(keptDraft("d1")).toBeNull();
  });

  it("asks where to file it where it's on, then opens the document with the draft to begin", async () => {
    await start(true);
    expect(dialog()).toBeNull();
    expect(filing.mock.lastCall![0]).toMatchObject({ open: true, title: "Draft with AI" });
    created.mockResolvedValue("d2");
    await act(async () => void (await filing.mock.lastCall![0].onPick(CLIENT)));
    expect(push).toHaveBeenCalledWith("/docs/d2");
    expect(keptDraft("d2")).toMatchObject({ stage: "ask", request: "" });
  });
});
