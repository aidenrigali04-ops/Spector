// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SuggestedNumber } from "@spector/core";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

const createMatter = vi.fn();
const nextNumberFor = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/connect-actions", () => ({ createMatter }));
vi.mock("@/app/(paper)/(app)/matters/actions", () => ({ nextNumberFor }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify: () => {} }) }));

const { CreateMatterSheet } = await import("./create-matter-sheet");

/** The number Create matter fills in: the server's answer, which has the whole firm's matters to go by. */
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const CLIENT = { id: "00000000-0000-4000-8000-0000000005c1", name: "Marlowe Freight LLC", practiceArea: null, responsibleId: null };
const ALDER = { id: "00000000-0000-4000-8000-0000000005c2", name: "Alder Mills", kind: "organization", status: "active", practiceArea: "Real estate", responsibleId: null, numbers: ["2026-0001"] };
const BIRCH = { ...ALDER, id: "00000000-0000-4000-8000-0000000005c3", name: "Birch Quarry", practiceArea: null };
const FIRMS = { number: "2026-0032", follows: "firm" } as const;

let root: Root;
let host: HTMLDivElement;
let answer: (next: SuggestedNumber | null) => Promise<void>;
let fail: () => Promise<void>;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  createMatter.mockReset().mockResolvedValue({ ok: true, id: "m1" });
  nextNumberFor.mockReset().mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        answer = (next) => act(async () => resolve(next));
        fail = () => act(async () => reject(new Error("offline")));
      }),
  );
  vi.stubGlobal("fetch", async () => Response.json({ clients: [ALDER, BIRCH] }));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const open = (client: typeof CLIENT | null = CLIENT) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <CreateMatterSheet
          client={client}
          attorneys={[{ value: DANA, label: "Dana Reyes" }]}
          practices={[]}
          viewerId={DANA}
          open
          onOpenChange={() => {}}
          opener={createRef<HTMLElement>()}
          onCreated={() => {}}
        />
      </TooltipProvider>,
    ),
  );
const field = (label: string) => {
  const of = [...document.querySelectorAll("label")].find((l) => l.textContent === label)!;
  return document.getElementById(of.htmlFor) as HTMLInputElement;
};
const said = () => {
  const number = field("Number");
  const words = (number.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent).filter(Boolean);
  return { number: number.value, says: words.join(" ") || null };
};
const type = (label: string, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(label), value);
    field(label).dispatchEvent(new Event("input", { bubbles: true }));
  });
const create = () => act(async () => document.querySelector("form")!.requestSubmit());
/** Opens the list of clients, which are searched for after a moment, and picks one. */
const pick = async (name: string) => {
  await act(async () => {
    field("Client").focus();
    field("Client").dispatchEvent(new Event("input", { bubbles: true }));
  });
  if (document.querySelector('[role="listbox"]')!.hasAttribute("hidden")) await act(async () => field("Client").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await vi.waitFor(() => expect(document.querySelectorAll('[role="option"]').length).toBe(2));
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent!.includes(name))!.click());
};

describe("the number Create matter suggests", () => {
  it("is the server's, which it says it's looking for", async () => {
    await open();
    expect(said()).toEqual({ number: "", says: "Finding the next number…" });
    expect(nextNumberFor).toHaveBeenCalledWith(CLIENT.id);
    await answer(FIRMS);
    expect(said()).toEqual({ number: "2026-0032", says: "Next in the firm's numbering. You can change it." });
    await type("Name", "Lease review");
    await create();
    expect(createMatter).toHaveBeenCalledWith({ clientId: CLIENT.id, name: "Lease review", number: "2026-0032", practiceArea: null, leadId: DANA });
  });

  it("says when it follows the client's own numbering", async () => {
    await open();
    await answer({ number: "1001.005", follows: "client" });
    expect(said()).toEqual({ number: "1001.005", says: "Next in this client's numbering. You can change it." });
  });

  it("never takes the place of one the person typed", async () => {
    await open();
    await type("Number", "MAR-7");
    expect(said().says).toBeNull();
    await answer(FIRMS);
    expect(said()).toEqual({ number: "MAR-7", says: null });
  });

  it("is left to the person when there's nothing to go by, or the server can't be reached", async () => {
    await open();
    await answer(null);
    expect(said()).toEqual({ number: "", says: "Type the number your firm would give it." });
    act(() => root.unmount());
    root = createRoot(host);
    await open();
    await fail();
    expect(said()).toEqual({ number: "", says: "Type the number your firm would give it." });
    await type("Name", "Lease review");
    await create();
    expect(createMatter).not.toHaveBeenCalled();
    expect(said().says).toContain("Give the matter a number.");
  });

  it("is waited for by a Create pressed too soon, which sends what the fields say then", async () => {
    await open();
    await type("Name", "Lease");
    await create();
    await create();
    expect(createMatter).not.toHaveBeenCalled();
    expect(said()).toEqual({ number: "", says: "Finding the next number…" });
    await type("Name", "Lease review");
    await answer(FIRMS);
    expect(createMatter.mock.calls).toEqual([[expect.objectContaining({ name: "Lease review", number: "2026-0032" })]]);
    expect(said().says).toBe("Next in the firm's numbering. You can change it.");
  });

  it("isn't waited for where the person typed one", async () => {
    await open();
    await type("Name", "Lease review");
    await type("Number", "MAR-7");
    await create();
    expect(createMatter).toHaveBeenCalledWith(expect.objectContaining({ number: "MAR-7" }));
  });

  it("follows the client that's picked, and picking the same one again changes nothing", async () => {
    await open(null);
    expect(said()).toEqual({ number: "", says: "Pick the client first: the number depends on it." });
    const input = field("Client");
    await pick("Alder Mills");
    // The field is the same one, so the list stays closed.
    expect(field("Client")).toBe(input);
    expect(input.getAttribute("aria-expanded")).toBe("false");
    await answer(FIRMS);
    await pick("Alder Mills");
    expect(said().number).toBe("2026-0032");
  });

  it("sends nothing when another client was picked while Create waited", async () => {
    await open(null);
    await pick("Alder Mills");
    await type("Name", "Lease review");
    await create();
    const first = answer;
    await pick("Birch Quarry");
    await first(FIRMS);
    expect(createMatter).not.toHaveBeenCalled();
    expect(said().number).toBe("");
    await answer({ number: "2026-0033", follows: "firm" });
    expect(said().number).toBe("2026-0033");
    await create();
    expect(createMatter.mock.calls).toEqual([[expect.objectContaining({ clientId: BIRCH.id, number: "2026-0033" })]]);
  });

  it("drops what was said about the number when another client's is filled in", async () => {
    await open(null);
    await pick("Alder Mills");
    await answer(null);
    await type("Name", "Lease review");
    await create();
    expect(said().says).toContain("Give the matter a number.");
    await pick("Birch Quarry");
    await answer(FIRMS);
    expect(said()).toEqual({ number: "2026-0032", says: "Next in the firm's numbering. You can change it." });
  });
});
