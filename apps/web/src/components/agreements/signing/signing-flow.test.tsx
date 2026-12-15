// @vitest-environment jsdom
import { markupToDoc } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { SigningView } from "@/server/agreements/signing";

/*
 * Signing, step by step (Agreements, slice 18): the panel beside the letter lists the signer's own fields with where
 * each sits, one button names the next step, agreeing to sign electronically comes first (over the letter on a
 * phone), and wherever there's nothing to do the panel says why and who to ask.
 */

const finishSigning = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("@/app/(paper)/(sign)/sign/[token]/actions", () => ({
  finishSigning,
  declineSigning: vi.fn(),
  signingPageOpened: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const { SigningPage } = await import("./signing-page");

const TOKEN = "c".repeat(64);
const BODY = "# Hourly fee agreement\n\n## Invoices\n\n[[initials:client]] Client has read and understands the rates above.\n\n**Client**\n\n[[signature:client]]\n\n[[date:client]]";
const ada: SigningView["me"] = { id: "r-ada", name: "Ada Moss", email: "ada@acme.example", role: "signer", role_key: "client", status: "sent", color: 0, turn: true };
const party = (over: Partial<SigningView["recipients"][number]>): SigningView["recipients"][number] => ({
  id: "r-ada",
  name: "Ada Moss",
  role: "signer",
  role_key: "client",
  status: "sent",
  color: 0,
  signing_order: 1,
  completed_at: null,
  ...over,
});
const rachel = party({ id: "r-rachel", name: "Rachel Lee", role_key: "firm", status: "pending", color: 1, signing_order: 2 });

function view(over: { agreement?: Partial<SigningView["agreement"]>; me?: Partial<SigningView["me"]>; recipients?: SigningView["recipients"] } = {}): SigningView {
  return {
    agreement: {
      id: "ag-1",
      title: "Hourly fee agreement",
      status: "sent",
      sent_at: "2026-12-14T15:00:00Z",
      expires_at: "2026-12-28T15:00:00Z",
      completed_at: null,
      signing_order: true,
      content_hash: null,
      content: markupToDoc(BODY),
      variables: {},
      message: null,
      ...over.agreement,
    },
    firm: { name: "Hale & Ortiz LLP", timezone: "America/New_York" },
    sender: "Rachel Lee",
    me: { ...ada, ...over.me },
    recipients: over.recipients ?? [party({}), rachel],
    values: [],
    host: null,
  };
}

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  finishSigning.mockReset();
  finishSigning.mockResolvedValue({ ok: true, data: { status: "sent", opened: 0 } });
  for (const f of Object.values(router)) f.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "matchMedia");
});

/** A screen as wide as this, to the page's own questions about its width. */
const screen = (width: number) => {
  window.matchMedia = ((query: string) => {
    const min = /min-width: (\d+)px/.exec(query);
    return { matches: min ? width >= Number(min[1]) : false } as MediaQueryList;
  }) as typeof window.matchMedia;
};

function render(v: SigningView, back: string | null = null) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <SigningPage token={TOKEN} view={v} back={back} />
      </TooltipProvider>,
    ),
  );
}

/** Lets what waits for the next frame, or for a dialog to have closed, happen. */
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const panel = () => host.querySelector("aside")!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const press = async (el: HTMLElement | null | undefined) => {
  await act(async () => el!.click());
  await settle();
};
const tick = (within: ParentNode) => press(within.querySelector<HTMLElement>('button[role="checkbox"]'));
const steps = () => [...panel().querySelectorAll('[aria-label="Your part"] ol button')].map((b) => b.textContent);

describe("signing, one step at a time", () => {
  it("lists their part with where each sits, then walks it: agree, initial, sign, finish", async () => {
    screen(1440);
    render(view());
    expect(panel().textContent).toContain("Rachel Lee sent you this to read and sign.");
    expect(steps()).toEqual(["1InitialsInvoicesNot done yet", "2SignatureAt the endNot done yet"]);
    expect(panel().textContent).toContain("The date fills itself in when you finish.");
    expect(panel().textContent).toContain("Open until");

    await tick(panel());
    await press(button("Start signing"));
    expect(document.activeElement?.id).toBe("sign-field-initials-client-1");
    expect(panel().textContent).toContain("You agreed to sign electronically.");

    await press(button("Add your initials"));
    await press(button("Adopt and initial"));
    // Closed, it goes on to the next field, and the button names it.
    expect(dialog()).toBeNull();
    expect(document.activeElement?.id).toBe("sign-field-signature-client-1");
    expect(steps()[0]).toBe("InitialsInvoicesDone");
    expect(panel().textContent).toContain("1 of 2 done");

    await press(button("Add your signature"));
    await press(button("Adopt and sign"));
    expect(panel().textContent).toContain("2 of 2 done");
    const finish = button("Finish signing")!;
    expect(document.activeElement).toBe(finish);
    expect(finishSigning).not.toHaveBeenCalled();
    await press(finish);
    expect(finishSigning).toHaveBeenCalledWith(
      TOKEN,
      {
        "initials-client-1": { method: "typed", text: "AM", style: "script" },
        "signature-client-1": { method: "typed", text: "Ada Moss", style: "script" },
      },
      true,
    );
    expect(router.refresh).toHaveBeenCalled();
  });

  it("signs in the hand they initialled in", async () => {
    render(view());
    await tick(panel());
    await press(button("Start signing"));
    await press(button("Add your initials"));
    const hand = (label: string) =>
      [...document.querySelectorAll('[aria-label="Signature style"] label')].find((l) => l.textContent?.startsWith(label))!.querySelector("input")!;
    act(() => hand("Formal").click());
    await press(button("Adopt and initial"));
    await press(button("Add your signature"));
    expect(hand("Formal").checked).toBe(true);
  });

  it("goes back to the field when its dialog is closed without signing", async () => {
    render(view());
    await tick(panel());
    await press(button("Start signing"));
    await press(button("Add your initials"));
    await press(button("Cancel"));
    expect(dialog()).toBeNull();
    expect(document.activeElement?.id).toBe("sign-field-initials-client-1");
    expect(button("Add your initials")).toBeDefined();
  });

  it("says beside the button what stopped it, and keeps what they filled in", async () => {
    finishSigning.mockResolvedValue({ ok: false, error: "conflict", message: "This agreement was withdrawn while you were signing." });
    render(view({ agreement: { content: markupToDoc("[[text:client:Company]]") } }));
    await tick(panel());
    await press(button("Start signing"));
    const company = document.querySelector<HTMLInputElement>('input[aria-label="Company, required"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(company, "Acme Inc.");
      company.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press(button("Finish signing"));
    expect(panel().querySelector('[role="alert"]')!.textContent).toBe("Not signed yet. This agreement was withdrawn while you were signing.");
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Company, required"]')!.value).toBe("Acme Inc.");
  });

  it("asks before leaving only once something is filled in", async () => {
    render(view());
    const leaving = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    await tick(panel());
    await press(button("Start signing"));
    expect(leaving()).toBe(false);
    await press(button("Add your initials"));
    await press(button("Adopt and initial"));
    expect(leaving()).toBe(true);
  });
});

describe("agreeing to sign electronically", () => {
  const WORDS = [
    "Your electronic signature binds you as a handwritten one would.",
    "You can ask Hale & Ortiz LLP for a paper copy to sign instead.",
    "You can withdraw this consent before you finish by declining.",
    "You need a device that opens this page to read and keep a copy: print it or save it as a PDF from this page.",
    "I agree to use electronic records and signatures for this agreement.",
  ];

  it("comes first: the button points at the box until it's ticked, and nothing starts", async () => {
    screen(1440);
    render(view());
    for (const said of WORDS) expect(panel().textContent).toContain(said);
    await press(button("Start signing"));
    const box = panel().querySelector<HTMLElement>('button[role="checkbox"]')!;
    expect(panel().textContent).toContain("Tick the box above to agree first.");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(box);
    expect(button("Start signing")).toBeDefined();
    await press(box);
    expect(panel().textContent).not.toContain("Tick the box above to agree first.");
  });

  it("opens over the letter on a phone, and then goes to the first field", async () => {
    screen(390);
    render(view());
    await press(button("Start signing"));
    expect(dialog()!.textContent).toContain("Before you sign");
    for (const said of WORDS) expect(dialog()!.textContent).toContain(said);
    await press(button("Start signing", dialog()!));
    expect(dialog()!.textContent).toContain("Tick the box above to agree first.");
    await tick(dialog()!);
    await press(button("Start signing", dialog()!));
    expect(dialog()).toBeNull();
    expect(document.activeElement?.id).toBe("sign-field-initials-client-1");
  });

  it("starts from their own signature box too", async () => {
    screen(390);
    render(view());
    await press(document.getElementById("sign-field-signature-client-1"));
    expect(dialog()!.textContent).toContain("Before you sign");
  });
});

describe("the firm's own, and approvers", () => {
  it("says who gets it next, folds what they've read before, and goes back to the agreement", async () => {
    render(
      view({
        me: { id: "r-rachel", name: "Rachel Lee", role_key: "client" },
        recipients: [party({ id: "r-rachel", name: "Rachel Lee" }), party({ id: "r-ada", status: "pending", signing_order: 2, role_key: "other" })],
        agreement: { content: markupToDoc("[[checkbox:client:Reviewed]]") },
      }),
      "/agreements/ag-1",
    );
    expect(panel().textContent).toContain("Sign Hourly fee agreement for Hale & Ortiz LLP.");
    expect(panel().textContent).toContain("Ada Moss gets the link once you have.");
    expect(panel().querySelector("details")!.open).toBe(false);
    await tick(panel());
    await press(button("Start signing"));
    await tick(host.querySelector("article")!);
    await press(button("Finish signing"));
    expect(router.push).toHaveBeenCalledWith("/agreements/ag-1?signed=1");
  });

  it("gives an approver one step", async () => {
    render(view({ me: { role: "approver", role_key: null }, recipients: [party({ role: "approver", role_key: null }), rachel] }));
    expect(panel().textContent).toContain("Rachel Lee sent you this to read and approve.");
    expect(button("Start signing")).toBeUndefined();
    await press(button("Approve"));
    expect(finishSigning).not.toHaveBeenCalled();
    await tick(panel());
    await press(button("Approve"));
    expect(finishSigning).toHaveBeenCalledWith(TOKEN, {}, true);
  });
});

describe("when there's nothing for them to do", () => {
  const standing = () => panel().querySelector('[aria-label="Where this agreement stands"]')!.textContent;

  it("says whose turn it is, and that the firm has a step left without saying whose", () => {
    const mine = party({ status: "pending", signing_order: 2 });
    render(view({ me: { status: "pending", turn: false }, recipients: [party({ id: "r-bo", name: "Bo Reyes", signing_order: 1 }), mine] }));
    expect(standing()).toBe("Not your turn yetBo Reyes signs first. You'll get a message when it's yours.");
    act(() => root!.unmount());
    host.remove();
    // The database leaves the firm's own approver out of what a client is given.
    render(view({ me: { status: "pending", turn: false }, recipients: [mine] }));
    expect(standing()).toBe("Not your turn yetHale & Ortiz LLP has a step to finish first. You'll get a message when it's yours.");
  });

  it.each<[SigningView["agreement"]["status"], string, string]>([
    ["declined", "This agreement was declined", "Bo Reyes declined it. There's nothing to sign. Rachel Lee has been told; ask them what happens next."],
    ["voided", "This agreement was withdrawn", "Hale & Ortiz LLP withdrew it. There's nothing to sign. If you have a question, ask Rachel Lee."],
    ["expired", "This agreement has expired", "Ask Rachel Lee to send it again."],
  ])("says why and who to ask when it's %s", (status, title, said) => {
    render(view({ agreement: { status }, recipients: [party({}), party({ id: "r-bo", name: "Bo Reyes", status: status === "declined" ? "declined" : "sent" })] }));
    expect(standing()).toContain(title);
    expect(standing()).toContain(said);
    expect(button("Start signing")).toBeUndefined();
    expect(button("Decline to sign")).toBeUndefined();
  });

  it("offers a copy to keep once everyone has signed", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(view({ agreement: { status: "completed", completed_at: "2026-12-14T18:00:00Z" }, me: { status: "signed" } }));
    expect(standing()).toContain("Everyone has signed");
    const copies = [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Print or save a copy");
    expect(copies).toHaveLength(1);
    await press(copies[0]);
    expect(print).toHaveBeenCalled();
  });
});
