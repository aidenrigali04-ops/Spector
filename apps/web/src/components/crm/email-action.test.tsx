// @vitest-environment jsdom
import type { FollowUpAnswer, FollowUpDraft } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

const openMail = vi.fn();
vi.mock("../portal/mail-link", async (importActual) => ({ ...(await importActual<typeof import("../portal/mail-link")>()), openMail }));
const { EmailAction, MAIL_LINK_MAX } = await import("./email-action");

/** Email on a client's or a contact's page: what Spector drafts, what it never writes over, and what goes to the mail app. All invented. */
const DRAFT: Extract<FollowUpDraft, { status: "drafted" }> = {
  status: "drafted",
  subject: "The hearing on the motion",
  text: "Hello Marcus,\n\nI will send you the motion tomorrow.\n\nBest regards,\nDana Okafor\nMarrow & Lisle LLP",
  leftOut: ["He would settle at $125,000."],
  dropped: 1,
  notThere: ["January 21"],
  records: [{ kind: "invoice", title: "Invoice 0141", of: "Matter 2026-0001", href: "/invoices/i1" }],
};
const ANSWER: FollowUpAnswer = { draft: DRAFT, from: "The call on December 28, 2026", notRead: ["Something newer is marked as strategy."] };

let root: Root;
let host: HTMLElement;
let n = 0;
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const copied = vi.fn<(text: string) => Promise<void>>();
const answers = (body: object, status = 200) => fetched.mockImplementation(async () => Response.json(body, { status }));

const show = (over: { email?: string | null; drafts?: boolean } = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <EmailAction object="person" id={`p${n}`} name="Marcus Hale" email="marcus.hale@example.com" viewerId="dana" drafts {...over} />
      </TooltipProvider>,
    ),
  );
const page = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name);
const click = (name: string) => act(async () => button(name)!.click());
const subject = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
const message = () => document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!;
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const open = async () => {
  await show();
  await click("Email");
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n++;
  fetched.mockReset();
  openMail.mockReset();
  copied.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", fetched);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("Email", () => {
  it("is a link to the mail app where Spector can't draft, and says when there's no address", async () => {
    await show({ drafts: false });
    expect(button("Email")).toMatchObject({ tagName: "A" });
    expect(button("Email")!.getAttribute("href")).toBe("mailto:marcus.hale@example.com");
    await show({ email: null });
    expect(button("Email")?.tagName).not.toBe("A");
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("opens an empty message, and asks Spector nothing until someone presses for it", async () => {
    await open();
    expect(page()).toContain("Email Marcus Hale");
    expect([subject().value, message().value]).toEqual(["", ""]);
    expect(fetched).not.toHaveBeenCalled();
    expect(button("Open in your mail app")).toMatchObject({ disabled: false });
    expect(button("Copy message")).toMatchObject({ disabled: true });
  });
});

describe("a draft", () => {
  it("fills in the subject and the message, and says what it's from, what it used and what was left out", async () => {
    answers(ANSWER);
    await open();
    await click("Draft it");
    expect(fetched).toHaveBeenCalledWith("/api/crm/follow-up", expect.objectContaining({ body: JSON.stringify({ object: "person", id: `p${n}` }) }));
    expect([subject().value, message().value]).toEqual([DRAFT.subject, DRAFT.text]);
    expect(document.activeElement).toBe(message());
    for (const said of ["Drafted from the call on December 28, 2026. Read it before you send it.", "Invoice 0141", "Kept out as the firm's own: 1 line", "He would settle at $125,000.", "One point was left out", "nothing on file says it: January 21", "Something newer is marked as strategy."]) expect(page()).toContain(said);
    expect(openMail).not.toHaveBeenCalled();
  });

  it("isn't offered over words someone typed", async () => {
    await open();
    await type(message(), "Hi Marcus, ");
    expect(button("Draft it")).toBeUndefined();
    expect(page()).toContain("empty the subject and the message");
    await type(message(), "");
    expect(button("Draft it")).toBeDefined();
  });

  it("that comes after someone started typing waits to be put in", async () => {
    let come: (r: Response) => void = () => {};
    fetched.mockImplementation(() => new Promise((ok) => (come = ok)));
    await open();
    await click("Draft it");
    expect(page()).toContain("Reading the latest activity…");
    await type(message(), "Hi Marcus, ");
    await act(async () => come(Response.json(ANSWER)));
    expect(message().value).toBe("Hi Marcus, ");
    expect(page()).toContain("You wrote something first");
    await click("Use the draft instead");
    expect(message().value).toBe(DRAFT.text);
  });

  it("can be asked for again until it's changed", async () => {
    answers(ANSWER);
    await open();
    await click("Draft it");
    expect(button("Draft again")).toBeDefined();
    await type(message(), `${DRAFT.text}\nPS`);
    expect(button("Draft again")).toBeUndefined();
  });

  it.each([
    [{ status: "empty" }, "There's no call, meeting or note to write from yet."],
    [{ status: "nothing", leftOut: ["Strategy: wait."] }, "Spector found nothing in the latest note for them."],
    [{ status: "unbacked" }, "couldn't show where it comes from"],
    [{ status: "refused" }, "Spector couldn't draft this email."],
  ])("says what came of it when there's none: %j", async (draft, says) => {
    answers({ draft, from: null, notRead: [] });
    await open();
    await click("Draft it");
    expect(page()).toContain(says);
    expect(message().value).toBe("");
    if (draft.status === "nothing") expect(page()).toContain("Strategy: wait.");
    expect(button("Try again")).toBeDefined();
  });

  it("says what went wrong, and offers another try only when that could come out another way", async () => {
    answers({ error: "You've reached today's limit." }, 429);
    await open();
    await click("Draft it");
    expect(page()).toContain("You've reached today's limit.");
    expect(button("Try again")).toBeDefined();
    answers({ error: "This client declined AI use." }, 403);
    await click("Try again");
    expect(page()).toContain("This client declined AI use.");
    expect(button("Try again")).toBeUndefined();
  });

  it("can be stopped, and one that comes after the sheet closed changes nothing", async () => {
    fetched.mockImplementation((_, init) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(new Error("aborted")))));
    await open();
    await click("Draft it");
    await click("Stop");
    expect(page()).toContain("Stopped.");
    await click("Try again");
    await click("Close");
    await click("Email");
    expect(message().value).toBe("");
    expect(button("Draft it")).toBeDefined();
  });
});

describe("what's sent", () => {
  it("goes to the mail app as it's written, and stays here when the sheet closes", async () => {
    await open();
    await type(subject(), "Receipts & more");
    await type(message(), "Hello,\n\nPlease send them.");
    await click("Open in your mail app");
    expect(openMail).toHaveBeenCalledWith("mailto:marcus.hale@example.com?subject=Receipts%20%26%20more&body=Hello%2C%0D%0A%0D%0APlease%20send%20them.");
    expect(page()).toContain("It's in your mail app. Send it from there.");
    await click("Close");
    await click("Email");
    expect(message().value).toBe("Hello,\n\nPlease send them.");
    expect(page()).not.toContain("It's in your mail app.");
  });

  it("is copied when a link can't hold it, and says so", async () => {
    await open();
    await type(subject(), "Long");
    await type(message(), "x".repeat(MAIL_LINK_MAX));
    await click("Open in your mail app");
    expect(copied).toHaveBeenCalledWith("x".repeat(MAIL_LINK_MAX));
    expect(openMail).toHaveBeenCalledWith("mailto:marcus.hale@example.com?subject=Long");
    expect(page()).toContain("so it's copied. Paste it into the email.");
  });

  it("can be copied, and says when it couldn't be", async () => {
    await open();
    await type(message(), "Hello");
    await click("Copy message");
    expect(page()).toContain("Message copied.");
    copied.mockRejectedValue(new Error("no"));
    await click("Copy message");
    expect(page()).toContain("Couldn't copy it.");
  });
});
