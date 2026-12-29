// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PortalFirm } from "@/server/portal/client";

const sendInquiry = vi.fn();
const sendAnswer = vi.fn();
// After sending, the booking step reads the open times (booking-step.test.tsx covers it): none here.
vi.mock("@/app/(paper)/(intake)/intake/[address]/actions", () => ({ sendInquiry, sendAnswer, loadBooking: async () => null, bookTime: async () => ({ ok: false, error: "link" }) }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { IntakeFormView } = await import("./intake-form");
type SentTo = import("./intake-form").SentTo;
type PublicForm = import("@/server/intake-forms").PublicForm;

// An invented firm.
const FORM: PortalFirm = {
  firm: "Fenwick & Doyle",
  color: "#0f766e",
  font: "inter",
  footer: "12 Mill Lane",
  privacy_url: null,
  logo: null,
  logo_on_brand: null,
  time_zone: "America/New_York",
};

const PHONE = "(212) 555-0142 x12";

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
  sendAnswer.mockReset();
  window.history.replaceState(null, "");
});

function render(sent?: SentTo, forms?: PublicForm[]) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<IntakeFormView address="fenwick-doyle" form={FORM} forms={forms} phone={PHONE} sent={sent} />));
}

function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const l = [...host.querySelectorAll("label")].find((x) => x.textContent?.replace(" Optional", "").replace(/\s+/g, " ").trim() === label);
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

const press = (name: string) => act(async () => [...host.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!.click());
const next = () => act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")!.click());
/** The browser's next frame, when the form moves the focus to what's missing. */
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
const title = () => host.querySelector("h1")?.textContent;
const where = () => [...host.querySelectorAll("header p")].map((p) => p.textContent).find((x) => /^Step|^All done/.test(x ?? ""));
/** To the last step, with what the first asks. */
async function toLast() {
  type(field("What do you need help with?"), "My landlord kept my deposit.");
  await next();
  await next();
}

describe("the intake form", () => {
  it("is in the firm's name and colour, and starts with what they need", () => {
    render();
    expect(title()).toBe("Contact Fenwick & Doyle");
    expect(where()).toBe("Step 1 of 4");
    expect((host.firstElementChild as HTMLElement).style.getPropertyValue("--brand")).toBe("#0f766e");
    expect(host.textContent).toContain("12 Mill Lane");
    // Opening it doesn't take the keyboard.
    expect(document.activeElement).toBe(document.body);
  });

  it("says what's missing before going on, and sends nothing", async () => {
    render();
    await next();
    expect(where()).toBe("Step 1 of 4");
    expect(host.textContent).toContain("Tell the firm briefly what you need help with");
    // Nothing yet of what the later steps ask.
    expect(host.textContent).not.toContain("Add your name");
    await toLast();
    await next();
    expect(host.textContent).toContain("Add your name");
    expect(host.textContent).toContain("Add an email or a phone number so the firm can reach you");
    expect(field("Your name").getAttribute("aria-invalid")).toBe("true");
    type(field("Phone"), "555 0142");
    expect(field("Email").getAttribute("aria-invalid")).toBeNull();
    expect(sendInquiry).not.toHaveBeenCalled();
  });

  it("sends the inquiry once, with everyone involved, and only thanks the inquirer", async () => {
    sendInquiry.mockResolvedValue({ ok: true });
    render();
    type(field("What do you need help with?"), "My landlord kept my deposit.");
    await next();
    expect(title()).toBe("Who else is involved?");
    expect(document.activeElement).toBe(host.querySelector("h1"));
    type(field("Person or business"), "Granite Lettings");
    await press("Add someone else");
    type(field("Person or business 2"), "Tom Brandt");
    await press("Add someone else");
    type(field("Person or business 3"), "Wrong Name");
    await press("Remove Wrong Name");
    await next();
    expect(where()).toBe("Step 3 of 4");
    type(field("Your name"), "Theo Barnes");
    type(field("Email"), "theo@example.com");
    await next();
    expect(sendInquiry).toHaveBeenCalledTimes(1);
    const [address, sent] = sendInquiry.mock.calls[0]!;
    expect(address).toBe("fenwick-doyle");
    expect(sent).toMatchObject({ kind: "person", name: "Theo Barnes", summary: "My landlord kept my deposit.", otherParties: "Granite Lettings\nTom Brandt", website: "" });
    expect(sent.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(title()).toBe("Thank you, Theo");
    expect(host.textContent).toContain("Fenwick & Doyle has your message.");
    expect(host.querySelector("form")).toBeNull();
    expect(host.querySelector("a[href^=tel]")?.getAttribute("href")).toBe("tel:2125550142");
  });

  it("goes back a question with the browser's Back, and keeps what they wrote", async () => {
    render();
    await toLast();
    type(field("Your name"), "Theo Barnes");
    const back = () => act(() => new Promise<void>((done) => (window.addEventListener("popstate", () => done(), { once: true }), window.history.back())));
    await back();
    expect(title()).toBe("Who else is involved?");
    await back();
    expect(field("What do you need help with?").value).toBe("My landlord kept my deposit.");
    await next();
    await next();
    expect(field("Your name").value).toBe("Theo Barnes");
  });

  it("asks for a business's name when it's for a business, and doesn't call the business by its first word", async () => {
    sendInquiry.mockResolvedValue({ ok: true });
    render();
    act(() => host.querySelector<HTMLInputElement>("input[value=organization]")!.click());
    await toLast();
    type(field("Business name"), "Harbor Supply Inc.");
    type(field("Email"), "ada@example.com");
    await next();
    expect(title()).toBe("Thank you");
  });

  it("keeps what was typed when sending fails, and says why", async () => {
    sendInquiry.mockResolvedValue({ ok: false, error: "busy" });
    render();
    await toLast();
    type(field("Your name"), "Theo Barnes");
    type(field("Phone"), "555 0142");
    await next();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("a lot of messages");
    expect(field("Your name").value).toBe("Theo Barnes");
  });
});

describe("the form a firm sent to a client", () => {
  const TOKEN = "a".repeat(64);
  const LEAH: SentTo = { token: TOKEN, name: "Leah Brandt", kind: "person", lead: true };

  it("asks what happened and who else is involved, never who they are, and sends it by their link", async () => {
    sendAnswer.mockResolvedValue({ ok: true });
    render(LEAH);
    expect(title()).toBe("Hello, Leah");
    expect(where()).toBe("Step 1 of 3");
    expect(host.textContent).not.toContain("Who is this for?");
    await next();
    expect(host.textContent).toContain("Tell the firm briefly what you need help with");
    type(field("What do you need help with?"), "The heat has been off since December.");
    await next();
    expect(title()).toBe("Who else is involved?");
    expect(host.textContent).toContain("doesn't make you a client yet");
    type(field("Person or business"), "Brightwater Apartments LLC");
    await next();
    expect(sendInquiry).not.toHaveBeenCalled();
    expect(sendAnswer).toHaveBeenCalledWith("fenwick-doyle", TOKEN, expect.objectContaining({ summary: "The heat has been off since December.", otherParties: "Brightwater Apartments LLC" }));
    expect(title()).toBe("Thank you, Leah");
    expect(host.textContent).toContain("checks that it can take your case");
  });

  it("says nothing of becoming a client to someone who is one, and greets a business by its name", async () => {
    sendAnswer.mockResolvedValue({ ok: true });
    render({ ...LEAH, name: "Harbor Holdings", kind: "organization", lead: false });
    expect(title()).toBe("Hello, Harbor Holdings");
    type(field("What do you need help with?"), "A new lease.");
    await next();
    expect(host.textContent).not.toContain("doesn't make you a client yet");
    await next();
    expect(host.textContent).toContain("gets in touch if they need anything else");
  });

  it("says when the link has run out, or was answered meanwhile, and keeps what they wrote", async () => {
    sendAnswer.mockResolvedValueOnce({ ok: false, error: "link" }).mockResolvedValueOnce({ ok: false, error: "answered" });
    render(LEAH);
    type(field("What do you need help with?"), "The heat has been off.");
    await next();
    await next();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("This link has run out. Ask the firm for a new one.");
    await next();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("answered already");
  });
});

// Two of the firm's own, and what it asks someone who picks neither.
const RENTING: PublicForm = {
  version: "11111111-1111-4111-8111-111111111111",
  id: "21111111-1111-4111-8111-111111111111",
  name: "Real estate",
  covers: "Renting, buying, neighbors",
  general: false,
  ask: { label: "What happened?", help: "A few sentences is plenty." },
  questions: [
    { id: "note", type: "note", label: "Keep every notice you get." },
    { id: "about", type: "one", label: "What is it about?", options: ["Renting", "A neighbor", "Something else"], required: true },
    { id: "side", type: "one", label: "Are you the tenant or the landlord?", options: ["Tenant", "Landlord"], required: true, when: { question: "about", is: "Renting" } },
    { id: "need", type: "many", label: "What do you want?", options: ["Repairs", "My deposit", "To move out"] },
  ],
};
const FAMILY: PublicForm = { ...RENTING, version: "12222222-2222-4222-8222-222222222222", id: "22222222-2222-4222-8222-222222222222", name: "Family law", covers: null, questions: [] };
const GENERAL: PublicForm = {
  ...RENTING,
  version: "13333333-3333-4333-8333-333333333333",
  id: "23333333-3333-4333-8333-333333333333",
  name: "General",
  covers: null,
  general: true,
  ask: { label: "What do you need help with?", help: "" },
  questions: [{ id: "due", type: "yesno", label: "Is there a deadline?" }],
};

/** The choice under a question, by what each says. */
const choice = (question: string, answer: string) => {
  const set = [...host.querySelectorAll("fieldset")].find((f) => f.querySelector("legend")?.textContent?.startsWith(question));
  const found = [...(set?.querySelectorAll("label") ?? [])].find((l) => l.textContent?.startsWith(answer));
  if (!found) throw new Error(`No ${answer} under ${question}`);
  return found.querySelector("input")!;
};
const choose = (question: string, answer: string) => act(async () => choice(question, answer).click());

describe("a firm's own forms", () => {
  it("asks what they need first, then that form's questions, and sends what they said with the version they had open", async () => {
    sendInquiry.mockResolvedValue({ ok: true });
    render(undefined, [RENTING, FAMILY, GENERAL]);
    expect(where()).toBe("Step 1 of 5");
    expect(title()).toBe("What do you need help with?");
    // The general one isn't a choice: it's what "Something else" gets.
    expect([...host.querySelectorAll("fieldset label")].map((l) => l.querySelector("span")!.textContent)).toEqual(["Real estate", "Family law", "Something else"]);
    await next();
    expect(host.textContent).toContain("Pick the closest one");
    await frame();
    expect(document.activeElement?.closest("fieldset")).toBeTruthy();
    await choose("What do you need", "Real estate");
    expect(host.querySelector("fieldset")!.getAttribute("aria-invalid")).toBeNull();
    await next();
    expect(title()).toBe("Tell us what's going on");
    expect(host.textContent).toContain("Keep every notice you get.");
    expect(host.textContent).not.toContain("tenant or the landlord");
    await choose("What is it about?", "Renting");
    await choose("Are you the tenant", "Tenant");
    await choose("What do you want?", "My deposit");
    await choose("What do you want?", "Repairs");
    type(field("What happened?"), "The landlord kept it.");
    await next();
    type(field("Person or business"), "Granite Lettings");
    type(field("Who they are"), "My landlord");
    await next();
    type(field("Your name"), "Theo Barnes");
    type(field("Email"), "theo@example.com");
    await next();
    expect(sendInquiry.mock.calls[0]![1]).toMatchObject({
      version: RENTING.version,
      answers: { about: "Renting", side: "Tenant", need: ["My deposit", "Repairs"] },
      summary: "The landlord kept it.",
      otherParties: "Granite Lettings",
      others: [{ name: "Granite Lettings", role: "My landlord" }],
    });
    expect(title()).toBe("Thank you, Theo");
  });

  it("says which question needs an answer, and goes to it", async () => {
    render(undefined, [RENTING]);
    await choose("What do you need", "Real estate");
    await next();
    type(field("What happened?"), "It leaks.");
    await next();
    expect(title()).toBe("Tell us what's going on");
    expect(host.textContent).toContain("Choose an answer");
    await frame();
    expect(document.activeElement).toBe(choice("What is it about?", "Renting"));
    // Answering it opens the one that hangs on it, which is needed too.
    await choose("What is it about?", "Renting");
    expect(host.textContent).not.toContain("Choose an answer");
    await next();
    expect(host.textContent).toContain("Choose an answer");
    await choose("What is it about?", "A neighbor");
    expect(host.textContent).not.toContain("tenant or the landlord");
    await next();
    expect(title()).toBe("Who else is involved?");
  });

  it("keeps each form's answers when they change their mind, and asks the general one for something else", async () => {
    render(undefined, [RENTING, GENERAL]);
    await choose("What do you need", "Something else");
    await next();
    await choose("Is there a deadline?", "Yes");
    const back = () => act(() => new Promise<void>((done) => (window.addEventListener("popstate", () => done(), { once: true }), window.history.back())));
    await back();
    await choose("What do you need", "Real estate");
    await next();
    expect(host.textContent).not.toContain("Is there a deadline?");
    await choose("What is it about?", "A neighbor");
    await back();
    await choose("What do you need", "Something else");
    await next();
    expect(choice("Is there a deadline?", "Yes").checked).toBe(true);
  });

  it("doesn't ask what they need when there's only the general one, or for the client a form was sent to", async () => {
    render(undefined, [GENERAL]);
    expect(where()).toBe("Step 1 of 4");
    expect(host.textContent).toContain("Is there a deadline?");
    act(() => root?.unmount());
    host.remove();
    sendAnswer.mockResolvedValue({ ok: true });
    render({ token: "a-token", name: "Leah Brandt", kind: "person", lead: true }, [RENTING]);
    expect(title()).toBe("Hello, Leah");
    await choose("What is it about?", "A neighbor");
    type(field("What happened?"), "Noise.");
    await next();
    await next();
    expect(sendAnswer.mock.calls[0]![2]).toMatchObject({ version: RENTING.version, answers: { about: "A neighbor" } });
  });
});
