// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * `/send-for-signature` in a chat (Agreements): the templates are read the first time it's asked for, once however
 * often it's pressed while they load; the dialog opens filed under the chat's client and on its matter; a failed
 * read says so and opens nothing. The action and the dialog are stood in for.
 */

const templates = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const dialog = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ templatesForNewAgreement: templates }));
vi.mock("./new-agreement-dialog", () => ({
  NewAgreementDialog: (props: { open: boolean; templates: unknown; initialClient: unknown; initialMatter: unknown }) => {
    dialog(props);
    return props.open ? <div role="dialog">New agreement</div> : null;
  },
}));

const { useAgreementStarter } = await import("./start-agreement");
const { ShellContext } = await import("../shell/shell-context");

const CLIENT = { id: "5eed0000-0000-4000-8000-0000000c11e1", name: "Bellhaven Marine Supply Inc." };
const MATTER = "5eed0000-0000-4000-8000-00000000a771";

let host: HTMLDivElement;
let root: Root | null = null;
function Harness({ client, matter }: { client: typeof CLIENT | null; matter: string | null }) {
  const agreement = useAgreementStarter({ client, matter });
  return (
    <>
      <button type="button" onClick={agreement.start}>
        Start
      </button>
      {agreement.dialog}
    </>
  );
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  templates.mockReset();
  dialog.mockReset();
  notify.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
});

const start = () => host.querySelector("button")!.click();
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
function render(client: typeof CLIENT | null, matter: string | null) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ notify } as never}>
        <Harness client={client} matter={matter} />
      </ShellContext.Provider>,
    ),
  );
}

describe("starting an agreement from a chat", () => {
  it("opens at once while it reads the templates, once, filed under the chat's client and on its matter", async () => {
    templates.mockResolvedValue([]);
    render(CLIENT, MATTER);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    act(() => {
      start();
      start();
    });
    // Open before the templates come: the gallery holds their places.
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, templates: null }));
    await settle();
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, templates: [] }));
    expect(templates).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, initialClient: CLIENT, initialMatter: MATTER }));
    // Closed and asked for again: no second read.
    act(() => (dialog.mock.lastCall![0] as { onOpenChange: (o: boolean) => void }).onOpenChange(false));
    act(() => start());
    await settle();
    expect(templates).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("a chat that knows only its matter looks up the matter's client and files under it", async () => {
    templates.mockResolvedValue([]);
    const fetched = vi.fn<(url: string) => Promise<Response>>(async () =>
      Response.json({ client: CLIENT, signed: [], signedCount: 0, out: 0, drafts: 0 }),
    );
    vi.stubGlobal("fetch", fetched);
    render(null, MATTER);
    act(() => start());
    await settle();
    expect(fetched).toHaveBeenCalledWith(`/api/agreements/records/matter/${MATTER}`);
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, initialClient: CLIENT, initialMatter: MATTER }));
  });

  it("when the matter's client can't be read, it files on no matter and the member picks the client", async () => {
    templates.mockResolvedValue([]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    render(null, MATTER);
    act(() => start());
    await settle();
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, initialClient: null, initialMatter: null }));
  });

  it("with the client already known it looks nothing up", async () => {
    templates.mockResolvedValue([]);
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    render(CLIENT, MATTER);
    act(() => start());
    await settle();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("says so when the templates can't be read, closes, and tries again next time", async () => {
    templates.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    render(CLIENT, null);
    act(() => start());
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    await settle();
    expect(notify).toHaveBeenCalledWith("Couldn't load the templates. Try again.", { tone: "danger" });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    act(() => start());
    await settle();
    expect(templates).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  });
});
