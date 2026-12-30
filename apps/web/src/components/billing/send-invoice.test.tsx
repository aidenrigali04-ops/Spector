// @vitest-environment jsdom
import type { ReminderDraft } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvoiceDetail } from "@/lib/billing";
import { mailLink } from "@/lib/billing-email";

/** The Send dialog: sending from Spector, opening the same email in one's own mail app, and a drafted note on a past-due invoice. All invented. */

const actions = vi.hoisted(() => ({ sendInvoice: vi.fn(), invoicePayLink: vi.fn(), openMail: vi.fn(), notify: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: actions.refresh }) }));
vi.mock("@/app/(paper)/(app)/invoices/actions", () => ({ sendInvoice: actions.sendInvoice }));
vi.mock("@/app/(paper)/(app)/invoices/payments/actions", () => ({ invoicePayLink: actions.invoicePayLink }));
vi.mock("../portal/mail-link", () => ({ openMail: actions.openMail }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify: actions.notify }) }));
const { SendInvoice } = await import("./send-invoice");

const OMAR = { kind: "to" as const, name: "Omar Haddad", email: "omar@haddadtile.example" };
const invoice = (over: Partial<InvoiceDetail> = {}) =>
  ({
    id: `i${n}`,
    number: "QL-2026-0088",
    matterName: "Court Street lease",
    totalCents: 425_000,
    amountDueCents: 225_000,
    creditedCents: 0,
    clientCreditCents: 0,
    revisionOf: null,
    dueOn: "2026-12-02",
    recipients: [OMAR, { kind: "cc", name: "", email: "books@haddadtile.example" }],
    firm: { name: "Quarry Lane Law", letterhead: null },
    ...over,
  }) as unknown as InvoiceDetail;
const DRAFT: Extract<ReminderDraft, { status: "drafted" }> = {
  status: "drafted",
  text: "Thank you for your payment of $2,000.00. The rest is still unpaid.\n\nYou said on December 12 that you hoped to pay it this month. Is that still so?",
  from: [
    { kind: "payment", label: "Payment on December 3, 2026", text: "The client paid $2,000.00 by check.", href: "/invoices/i" },
    { kind: "said", label: "Call on December 12, 2026", text: "Omar hopes to pay the rest this month.", who: "Omar Haddad", href: "/matters/m" },
  ],
  dropped: 0,
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const copied = vi.fn<(text: string) => Promise<void>>();
let root: Root;
let host: HTMLElement;
let n = 0;
const dialog = () => document.querySelector("[role=dialog]")!;
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const press = (name: string) => act(async () => button(name)!.click());
const note = () => dialog().querySelector("textarea")!;
const type = (words: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(note(), words);
    note().dispatchEvent(new Event("input", { bubbles: true }));
  });
const email = () => dialog().querySelector("[data-testid=email-preview]")!.textContent;
const show = async (props: Partial<Parameters<typeof SendInvoice>[0]> = {}, open = "Send invoice") => {
  await act(() => root.render(<SendInvoice invoice={invoice()} emailOn payPath="/pay/abc" sentBefore={false} {...props} />));
  await press(open);
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n += 1;
  for (const f of [...Object.values(actions), fetched, copied]) f.mockReset();
  actions.invoicePayLink.mockResolvedValue({ ok: true, path: "/pay/abc" });
  copied.mockResolvedValue();
  vi.stubGlobal("fetch", fetched);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("sending an invoice", () => {
  it("goes from Spector with the PDF attached, where there's a mail server", async () => {
    actions.sendInvoice.mockResolvedValue({ ok: true, sent: true });
    await show();
    await type("Thank you.");
    expect(email()).toContain("Hello Omar Haddad,\n\nThank you.\n\n");
    expect(email()).toContain("The invoice is attached as a PDF.");
    expect(button("Open in your mail app")).toBeUndefined();
    await press("Send");
    expect(actions.sendInvoice).toHaveBeenCalledWith(`i${n}`, "Thank you.");
    expect(actions.notify).toHaveBeenCalledWith("Invoice sent to omar@haddadtile.example.", undefined);
  });

  it("opens in one's own mail app where there's none, once its payment link is made", async () => {
    await show({ emailOn: false });
    expect(dialog().textContent).toContain("Email isn't set up in Spector yet.");
    expect(dialog().querySelector(`a[href="/invoices/i${n}/pdf?download=1"]`)).not.toBeNull();
    // It goes with no file of its own, so it doesn't say it has one.
    expect(email()).not.toContain("attached");
    expect(button("Send")).toBeUndefined();
    await press("Open in your mail app");
    expect(actions.invoicePayLink).toHaveBeenCalledWith(`i${n}`);
    const [link] = actions.openMail.mock.calls[0] as [string];
    const url = new URL(link);
    expect([url.protocol, url.pathname, url.searchParams.get("cc"), url.searchParams.get("subject")]).toEqual(["mailto:", "omar@haddadtile.example", "books@haddadtile.example", "Invoice QL-2026-0088 from Quarry Lane Law: $2,250.00 due Dec 2, 2026"]);
    expect(url.searchParams.get("body")!.replaceAll("\r\n", "\n")).toBe(email());
    expect(dialog().querySelector("[role=status]")!.textContent).toBe("It's in your mail app. Attach the PDF and send it from there.");
    expect(actions.sendInvoice).not.toHaveBeenCalled();
  });

  it("is copied when it's too long for a mail link, or when that's asked for", async () => {
    await show({ emailOn: false });
    await press("Copy email");
    expect(copied).toHaveBeenCalledWith(email());
    expect(actions.openMail).not.toHaveBeenCalled();
    await type("A long note. ".repeat(70).trim());
    await press("Open in your mail app");
    expect(copied).toHaveBeenLastCalledWith(email());
    expect(actions.openMail).toHaveBeenCalledWith(expect.not.stringContaining("body="));
    expect(dialog().textContent).toContain("so it's copied. Paste it in, and attach the PDF.");
  });

  it("opens nothing with a payment link that couldn't be made", async () => {
    actions.invoicePayLink.mockResolvedValue({ ok: false, message: "This invoice isn't available." });
    await show({ emailOn: false });
    await press("Open in your mail app");
    expect(actions.openMail).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("This invoice isn't available.");
  });

  it("can still be opened for an invoice that names nobody", async () => {
    await show({ invoice: invoice({ recipients: [] }) });
    expect(dialog().textContent).toContain("This invoice names nobody under Bill to, so add the address in your mail app.");
    await press("Open in your mail app");
    expect(actions.openMail).toHaveBeenCalledWith(expect.stringMatching(/^mailto:\?subject=/));
  });

  it("is a link with everyone on it, and nothing they typed can add to it", () => {
    expect(mailLink({ subject: "A & B?", text: "one\ntwo" }, [OMAR, { name: "", email: "a&cc=x@y.example" }])).toBe("mailto:omar@haddadtile.example,a%26cc%3Dx@y.example?subject=A%20%26%20B%3F&body=one%0D%0Atwo");
  });
});

describe("a drafted note", () => {
  const drafts = () => show({ draftsFor: "ruth", sentBefore: true }, "Send again");
  it("isn't offered unless the invoice is past due", async () => {
    await show();
    expect(dialog().textContent).not.toContain("Draft with Spector");
  });

  it("goes into the note to change, says what it's from, and is sent only when Send is pressed", async () => {
    fetched.mockImplementationOnce(async () => Response.json({ draft: DRAFT }));
    await drafts();
    expect(fetched).not.toHaveBeenCalled();
    await press("Draft it");
    expect(fetched).toHaveBeenCalledWith(`/api/billing/invoices/i${n}/reminder`, expect.objectContaining({ method: "POST" }));
    expect(note().value).toBe(DRAFT.text);
    expect(document.activeElement).toBe(note());
    expect(email()).toContain(DRAFT.text);
    expect(dialog().querySelector("summary")!.textContent).toBe("Written from 2 things on file");
    expect([...dialog().querySelectorAll("details li")].map((li) => li.textContent)).toEqual(["Payment on December 3, 2026: The client paid $2,000.00 by check.", "Call on December 12, 2026, Omar Haddad: “Omar hopes to pay the rest this month.”"]);
    expect([...dialog().querySelectorAll("details a")].map((a) => a.getAttribute("href"))).toEqual(["/matters/m"]);
    expect(actions.sendInvoice).not.toHaveBeenCalled();
  });

  it("never writes over what someone typed", async () => {
    await drafts();
    await type("My own words.");
    expect(button("Draft it")).toBeUndefined();
    await type("");
    let answer!: (r: Response) => void;
    fetched.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    await press("Draft it");
    await type("I started writing.");
    await act(async () => answer(Response.json({ draft: DRAFT })));
    expect(note().value).toBe("I started writing.");
    expect(dialog().textContent).toContain("You wrote something first, so the draft wasn't put in.");
    await press("Use the draft instead");
    expect(note().value).toBe(DRAFT.text);
  });

  it("says why there's none", async () => {
    for (const [reply, says] of [
      [Response.json({ draft: { status: "unbacked" } }), "Spector wrote something, but couldn't show where it comes from, so it isn't shown."],
      [Response.json({ error: "Reminders are held back for this invoice, so Spector doesn't draft one." }, { status: 409 }), "Reminders are held back for this invoice, so Spector doesn't draft one."],
    ] as const) {
      fetched.mockImplementationOnce(async () => reply);
      await drafts();
      await press("Draft it");
      expect(dialog().textContent).toContain(says);
      expect(note().value).toBe("");
      act(() => root.unmount());
      root = createRoot(host);
    }
  });
});
