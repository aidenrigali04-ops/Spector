// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignatureValue } from "@spector/core/agreements";
import { TooltipProvider } from "@/components/ui";

/*
 * The signing dialog (Agreements, slice 14), as PandaDoc's: a typed signature in one of three hands, drawn, or a
 * picture of their own uploaded. Preparing the picture (canvas work) is stood in for.
 */

const fromFile = vi.hoisted(() => vi.fn());
vi.mock("./signature-upload", async (importActual) => ({
  ...(await importActual<typeof import("./signature-upload")>()),
  signatureFromFile: fromFile,
}));

const { SignatureDialog } = await import("./signature-dialog");

const PNG = "data:image/png;base64,iVBORw0KGgo=";
let host: HTMLDivElement;
let root: Root | null = null;
let adopted: ReturnType<typeof vi.fn<(v: SignatureValue) => void>>;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  fromFile.mockReset();
  adopted = vi.fn<(v: SignatureValue) => void>();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render(kind: "signature" | "initials" = "signature", current?: SignatureValue) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <SignatureDialog open kind={kind} name="Ada Moss" ink="#2563eb" current={current} onAdopt={adopted} onOpenChange={() => {}} />
      </TooltipProvider>,
    ),
  );
}

const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name)!;
const radio = (label: string) =>
  [...document.querySelectorAll<HTMLLabelElement>('[role="radiogroup"][aria-label="Signature style"] label')]
    .find((l) => l.textContent?.startsWith(label))!
    .querySelector("input")!;
const choose = async (file: File) => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
};
const picture = () => new File(["x"], "signature.png", { type: "image/png" });

describe("adopting a signature", () => {
  it("types it in the hand chosen, script to start with, each hand showing their name", () => {
    render();
    expect(radio("Script").checked).toBe(true);
    const shown = [...document.querySelectorAll('[role="radiogroup"] label')].map((l) => l.textContent);
    expect(shown).toEqual(["ScriptAda Moss", "FormalAda Moss", "CasualAda Moss"]);
    act(() => radio("Formal").click());
    expect(radio("Formal").checked).toBe(true);
    act(() => button("Adopt and sign").click());
    expect(adopted).toHaveBeenCalledWith({ method: "typed", text: "Ada Moss", style: "formal" });
  });

  it("opens on the hand they adopted before", () => {
    render("signature", { method: "typed", text: "Ada M.", style: "casual" });
    expect(radio("Casual").checked).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Your full name"]')!.value).toBe("Ada M.");
  });

  it("uploads a picture of their own, shows it on the line, and signs with it", async () => {
    fromFile.mockResolvedValue({ ok: true, png: PNG });
    render();
    act(() => button("Upload").click());
    expect(button("Adopt and sign").disabled).toBe(true);
    await choose(picture());
    expect(fromFile).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLImageElement>('img[alt="Your uploaded signature"]')!.src).toBe(PNG);
    act(() => button("Adopt and sign").click());
    expect(adopted).toHaveBeenCalledWith({ method: "uploaded", text: "Ada Moss", image: PNG });
  });

  it("says why a picture can't be used, and signs with nothing until one can", async () => {
    fromFile.mockResolvedValue({ ok: false, message: "No signature showed up in that picture." });
    render("initials");
    act(() => button("Upload").click());
    await choose(picture());
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("No signature showed up in that picture.");
    expect(button("Adopt and initial").disabled).toBe(true);

    fromFile.mockResolvedValue({ ok: true, png: PNG });
    await choose(picture());
    expect(document.querySelector('[role="alert"]')).toBeNull();
    act(() => button("Adopt and initial").click());
    expect(adopted).toHaveBeenCalledWith({ method: "uploaded", text: "AM", image: PNG });
  });

  it("removes an uploaded picture to choose again", async () => {
    render("signature", { method: "uploaded", text: "Ada Moss", image: PNG });
    expect(document.querySelector('img[alt="Your uploaded signature"]')).not.toBeNull();
    act(() => button("Remove").click());
    expect(document.querySelector('img[alt="Your uploaded signature"]')).toBeNull();
    expect(button("Choose a picture of your signatureor drop it here · PNG, JPEG, WebP or GIF, up to 10 MB")).toBeDefined();
    expect(button("Adopt and sign").disabled).toBe(true);
  });
});
