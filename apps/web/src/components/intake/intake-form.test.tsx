// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { IntakeForm } from "@/server/intake";

const sendInquiry = vi.fn();
// After sending, the booking step reads the open times (booking-step.test.tsx covers it): none here.
vi.mock("@/app/(paper)/(intake)/intake/[address]/actions", () => ({ sendInquiry, loadBooking: async () => null, bookTime: async () => ({ ok: false, error: "link" }) }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { IntakeFormView } = await import("./intake-form");

// An invented firm.
const FORM: IntakeForm = { firm: "Fenwick & Doyle", color: "#0f766e", font: "inter", footer: "12 Mill Lane", privacy_url: null, logo: null };

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  sendInquiry.mockReset();
});

function render() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<IntakeFormView address="fenwick-doyle" form={FORM} />));
}

function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const l = [...host.querySelectorAll("label")].find((x) => x.textContent?.replace(" Optional", "").trim() === label);
  if (!l) throw new Error(`No field ${label}`);
  return host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${CSS.escape(l.htmlFor)}`)!;
}

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function send() {
  await act(async () => {
    host.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
  });
}

describe("the intake form", () => {
  it("is in the firm's name and colour", () => {
    render();
    expect(host.querySelector("h1")?.textContent).toBe("Contact Fenwick & Doyle");
    expect((host.firstElementChild as HTMLElement).style.getPropertyValue("--brand")).toBe("#0f766e");
    expect(host.textContent).toContain("12 Mill Lane");
  });

  it("says what's missing under each field, and sends nothing", async () => {
    render();
    await send();
    expect(sendInquiry).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Add your name");
    expect(host.textContent).toContain("Add an email or a phone number so the firm can reach you");
    expect(field("Your name").getAttribute("aria-invalid")).toBe("true");
  });

  it("sends the inquiry once and only thanks the inquirer", async () => {
    sendInquiry.mockResolvedValue({ ok: true });
    render();
    type(field("Your name"), "Theo Barnes");
    type(field("Email"), "theo@example.com");
    type(field("What do you need help with?"), "My landlord kept my deposit.");
    type(field("Anyone else involved"), "Granite Lettings");
    await send();
    expect(sendInquiry).toHaveBeenCalledTimes(1);
    const [address, sent] = sendInquiry.mock.calls[0]!;
    expect(address).toBe("fenwick-doyle");
    expect(sent).toMatchObject({ kind: "person", name: "Theo Barnes", otherParties: "Granite Lettings", website: "" });
    expect(sent.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(host.querySelector("h1")?.textContent).toBe("Thank you. Fenwick & Doyle has your message.");
    expect(host.querySelector("form")).toBeNull();
  });

  it("asks for a business's name when it's for a business", () => {
    render();
    act(() => host.querySelector<HTMLInputElement>("input[value=organization]")!.click());
    expect(() => field("Business name")).not.toThrow();
  });

  it("keeps what was typed when sending fails, and says why", async () => {
    sendInquiry.mockResolvedValue({ ok: false, error: "busy" });
    render();
    type(field("Your name"), "Theo Barnes");
    type(field("Phone"), "555 0142");
    type(field("What do you need help with?"), "A contract.");
    await send();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("a lot of messages");
    expect((field("Your name") as HTMLInputElement).value).toBe("Theo Barnes");
  });
});
