// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgreementTemplate } from "@/server/agreements/queries";

/*
 * `/send-for-signature` in a chat (Agreements): the templates are read the first time it's asked for, once however
 * often it's pressed while they load; the dialog opens filed under the chat's client and on its matter; a failed
 * read says so and opens nothing. "Prepare an engagement letter for Marcus" opens on that template, for who it names.
 * The action and the dialog are stood in for.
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

const { templateAsked, useAgreementStarter } = await import("./start-agreement");
const { ShellContext } = await import("../shell/shell-context");

const CLIENT = { id: "5eed0000-0000-4000-8000-0000000c11e1", name: "Bellhaven Marine Supply Inc." };
const MATTER = "5eed0000-0000-4000-8000-00000000a771";

const RIDGEWAY = { id: "5eed0000-0000-4000-8000-0000000c11e2", name: "Ridgeway Holdings LLC" };
const template = (name: string, source: "firm" | "spector" = "spector") => ({ id: `${source}:${name}`, name, source }) as unknown as AgreementTemplate;
const TEMPLATES = ["Engagement letter", "Hourly fee agreement", "Flat fee agreement", "Mutual NDA", "Conflict waiver"].map((name) => template(name));

let host: HTMLDivElement;
let root: Root | null = null;
let begin: ReturnType<typeof useAgreementStarter>["start"];
function Harness({ client, matter }: { client: typeof CLIENT | null; matter: string | null }) {
  const agreement = useAgreementStarter({ client, matter });
  useEffect(() => {
    begin = agreement.start;
  });
  return (
    <>
      <button type="button" onClick={() => agreement.start()}>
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
    templates.mockResolvedValue({ templates: [], describes: false });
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
    templates.mockResolvedValue({ templates: [], describes: false });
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
    templates.mockResolvedValue({ templates: [], describes: false });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    render(null, MATTER);
    act(() => start());
    await settle();
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, initialClient: null, initialMatter: null }));
  });

  it("with the client already known it looks nothing up", async () => {
    templates.mockResolvedValue({ templates: [], describes: false });
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    render(CLIENT, MATTER);
    act(() => start());
    await settle();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("says so when the templates can't be read, closes, and tries again next time", async () => {
    templates.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ templates: [], describes: false });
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

describe("an agreement a sentence asks for", () => {
  it("waits for the templates, then opens on the one asked for, for the client, matter and signer named", async () => {
    let come: (all: { templates: AgreementTemplate[]; describes: boolean }) => void = () => {};
    templates.mockReturnValue(new Promise((r) => (come = r)));
    render(CLIENT, MATTER);
    let done = false;
    act(() => void begin({ client: RIDGEWAY, matter: null, person: "p1", asks: "Prepare an engagement letter for Marcus Hale" }).then(() => (done = true)));
    await settle();
    // The box is still working: nothing half-filled shows meanwhile.
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(done).toBe(false);
    come({ templates: TEMPLATES, describes: false });
    await settle();
    expect(done).toBe(true);
    expect(dialog).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, initialTemplate: TEMPLATES[0], initialClient: RIDGEWAY, initialMatter: null, initialSigner: "p1" }),
    );
    // The next one, asked for by command, is the chat's own again.
    act(() => start());
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, initialTemplate: null, initialClient: CLIENT, initialMatter: MATTER, initialSigner: null }));
  });

  it("closed while the templates are on their way, it stays closed, and says nothing if they never come", async () => {
    const shut = () => act(() => (dialog.mock.lastCall![0] as { onOpenChange: (o: boolean) => void }).onOpenChange(false));
    let [come, fail]: [(all: { templates: AgreementTemplate[]; describes: boolean }) => void, (e: Error) => void] = [() => {}, () => {}];
    templates.mockImplementation(() => new Promise((r, no) => ([come, fail] = [r, no])));
    render(CLIENT, MATTER);
    act(() => start());
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    shut();
    await act(async () => fail(new Error("offline")));
    await settle();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(notify).not.toHaveBeenCalled();
    act(() => start());
    shut();
    await act(async () => come({ templates: TEMPLATES, describes: false }));
    await settle();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    // They came for the next one, which opens at once.
    act(() => start());
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, templates: TEMPLATES }));
    expect(templates).toHaveBeenCalledTimes(2);
  });

  it("is the chat's own client's when the sentence names nobody", async () => {
    templates.mockResolvedValue({ templates: TEMPLATES, describes: false });
    render(CLIENT, MATTER);
    act(() => void begin({ client: null, matter: null, person: null, asks: "Prepare an NDA" }));
    await settle();
    expect(dialog).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, initialTemplate: TEMPLATES[3], initialClient: CLIENT, initialMatter: MATTER }));
  });

  it.each([
    ["Prepare an engagement letter for Marcus", "Engagement letter"],
    ["Draft a RETAINER for Ridgeway", "Engagement letter"],
    ["Send a flat fee agreement to Ridgeway", "Flat fee agreement"],
    ["Prepare a non-disclosure agreement", "Mutual NDA"],
    ["Prepare a fee agreement for Ridgeway", null],
    ["Send this for signature", null],
  ])("%s", (words, name) => expect(templateAsked(words, TEMPLATES)?.name ?? null).toBe(name));

  it("takes the firm's own template before Spector's of the same name", () => {
    const own = template("Engagement letter", "firm");
    expect(templateAsked("an engagement letter", [...TEMPLATES, own])).toBe(own);
    expect(templateAsked("an engagement letter", [])).toBeNull();
  });
});
