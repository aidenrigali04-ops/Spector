// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkOffer, PortalFirm } from "@/server/portal/client";
import { EMPTY_FORM, PORTAL_COPY, type PortalFormState } from "./forms";

type Answer = PortalFormState | Promise<PortalFormState>;
const signIn = vi.fn<(prev: PortalFormState, form: FormData) => Answer>();
const join = vi.fn<(prev: PortalFormState, form: FormData) => Answer>();
const takeLink = vi.fn<(prev: void, form: FormData) => Promise<void>>();
const newPassword = vi.fn<(prev: PortalFormState, form: FormData) => Answer>();
vi.mock("@/app/(paper)/(portal)/portal/[address]/actions", () => ({ signIn, join, takeLink, newPassword }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { PortalSignIn } = await import("./portal-sign-in");
const { PortalJoin } = await import("./portal-join");
const { default: PortalError } = await import("@/app/(paper)/(portal)/error");

// An invented firm.
const FIRM: PortalFirm = {
  firm: "Fenwick & Doyle",
  color: "#0f766e",
  font: "inter",
  footer: "12 Mill Lane",
  privacy_url: null,
  logo: null,
  logo_on_brand: null,
  time_zone: "America/New_York",
};
const TOKEN = "b".repeat(64);

let root: Root;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const fn of [signIn, join, takeLink, newPassword]) fn.mockReset();
});

/** What the last form sent to `action` held, field by field. */
const sent = (action: { mock: { calls: [unknown, FormData][] } }) => Object.fromEntries(action.mock.calls.at(-1)![1]);
const heading = () => host.querySelector("h1")!.textContent;
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!;
const press = (name: string) => act(async () => button(name).click());
const field = (label: string) => {
  const l = [...host.querySelectorAll("label")].find((x) => x.textContent?.trim() === label)!;
  return document.getElementById(l.htmlFor) as HTMLInputElement;
};
const type = (label: string, value: string) =>
  act(() => {
    const el = field(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
/** What's said about a field, wherever it's written. */
const said = (label: string) =>
  (field(label).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

describe("signing in to a firm's portal", () => {
  const show = () => act(() => root.render(<PortalSignIn address="fenwick-doyle" firm={FIRM} />));

  it("is in the firm's name and colour, and says what to do with no password", () => {
    show();
    expect(heading()).toBe("Sign in to your portal");
    expect((host.firstElementChild as HTMLElement).style.getPropertyValue("--brand")).toBe("#0f766e");
    expect(host.textContent).toContain("Use the email address Fenwick & Doyle has for you.");
    expect(host.textContent).toContain("Ask Fenwick & Doyle for a link");
    expect([field("Email").autocomplete, field("Password").autocomplete]).toEqual(["username", "current-password"]);
  });

  it("sends what was typed, and says what's wrong on its field, where the keyboard lands", async () => {
    signIn.mockResolvedValue({ email: "ada@example.com", error: { field: "password", message: PORTAL_COPY.wrong } });
    show();
    type("Email", "ada@example.com");
    type("Password", "not the one");
    await press("Sign in");
    expect(sent(signIn)).toEqual({ address: "fenwick-doyle", email: "ada@example.com", password: "not the one" });
    expect(said("Password")).toContain(PORTAL_COPY.wrong);
    expect(document.activeElement).toBe(field("Password"));
    expect(field("Email").value).toBe("ada@example.com");
  });

  it("says it above the form when it's about neither", async () => {
    signIn.mockResolvedValue({ email: "ada@example.com", error: { field: null, message: PORTAL_COPY.limited } });
    show();
    await press("Sign in");
    expect(host.querySelector("[role=alert]")!.textContent).toContain(PORTAL_COPY.limited);
  });

  it("shows the password to check it", async () => {
    show();
    const toggle = host.querySelector<HTMLButtonElement>("[aria-label='Show password']")!;
    expect(field("Password").type).toBe("password");
    await act(async () => toggle.click());
    expect([field("Password").type, toggle.textContent, toggle.getAttribute("aria-label")]).toEqual(["text", "Hide", "Hide password"]);
  });
});

describe("a link the firm passed on", () => {
  const show = (offer: LinkOffer["offer"] | null) => {
    const link: LinkOffer | null = offer === null ? null : offer === "open" ? { offer } : { offer, email: "ada@example.com" };
    return act(() => root.render(<PortalJoin address="fenwick-doyle" token={TOKEN} firm={FIRM} link={link} />));
  };

  it("sets up a sign-in with the address it was made for", async () => {
    join.mockResolvedValue({ email: "grace@example.com", error: { field: "email", message: PORTAL_COPY.otherEmail } });
    show("open");
    expect(heading()).toBe("Set up your sign-in");
    expect(field("Choose a password").autocomplete).toBe("new-password");
    type("Email", "grace@example.com");
    type("Choose a password", "a long enough one");
    await press("Set password and sign in");
    expect(sent(join)).toEqual({ address: "fenwick-doyle", token: TOKEN, email: "grace@example.com", password: "a long enough one" });
    expect(said("Email")).toContain(PORTAL_COPY.otherEmail);
    expect(document.activeElement).toBe(field("Email"));
  });

  it("keeps the password of someone who has one: they sign in with it, and take the link", async () => {
    signIn.mockResolvedValue(EMPTY_FORM);
    show("open");
    await press("I already have a password here");
    expect(heading()).toBe("Sign in to your portal");
    await press("Sign in");
    expect(sent(signIn)).toMatchObject({ address: "fenwick-doyle", token: TOKEN });
    await press("I don't have a password yet");
    expect(heading()).toBe("Set up your sign-in");
  });

  it("is one press for someone signed in already, or a new password", async () => {
    takeLink.mockResolvedValue(undefined);
    show("yours");
    expect(heading()).toBe("You're signed in already");
    await press("Add it and go to my portal");
    expect(sent(takeLink)).toEqual({ address: "fenwick-doyle", token: TOKEN });
    await press("Choose a new password instead");
    expect(heading()).toBe("Choose a new password");
    await press("Keep the password I have");
    expect(heading()).toBe("You're signed in already");
  });

  it("asks someone signed in for a new password when the link needs one, and for nothing else", async () => {
    newPassword.mockResolvedValue({ email: "", error: { field: "password", message: PORTAL_COPY.used } });
    // They signed in on this page a moment ago, with the password they had.
    show("open");
    await press("I already have a password here");
    show("password");
    expect(heading()).toBe("Choose a new password");
    expect(host.textContent).toContain("It opens what Fenwick & Doyle shared with it, and everything you see here now.");
    expect([...host.querySelectorAll("label")].map((l) => l.textContent)).toEqual(["New password"]);
    // So a password manager replaces the right one.
    expect(host.querySelector<HTMLInputElement>("[autocomplete=username]")).toMatchObject({ value: "ada@example.com", hidden: true });
    type("New password", "the one they had");
    await press("Set password and go to my portal");
    expect(sent(newPassword)).toMatchObject({ address: "fenwick-doyle", token: TOKEN, password: "the one they had" });
    expect(said("New password")).toContain(PORTAL_COPY.used);
    expect(document.activeElement).toBe(field("New password"));
    expect(button("Keep the password I have")).toBeUndefined();
  });

  it("says it's no good any more, and where to sign in", async () => {
    show(null);
    expect(heading()).toBe("This link doesn't open any more");
    expect(host.textContent).toContain("Need a new link?Ask Fenwick & Doyle for one.");
    expect(host.querySelector<HTMLAnchorElement>("a[href='/portal/fenwick-doyle']")!.textContent).toBe("Sign in");
  });

  it("closed as it's used, says so too", async () => {
    join.mockResolvedValue({ ...EMPTY_FORM, closed: true });
    show("open");
    await press("Set password and sign in");
    expect(heading()).toBe("This link doesn't open any more");
  });
});

describe("on the way to something the firm asked for", () => {
  const ASKED = "0b9c6a52-6f0e-4c1d-9a53-2f6f1f8f7a01";

  it("says so as they sign in, and takes where they're going along", async () => {
    signIn.mockResolvedValue(EMPTY_FORM);
    act(() => root.render(<PortalSignIn address="fenwick-doyle" firm={FIRM} to={ASKED} />));
    expect(host.textContent).toContain("See what Fenwick & Doyle asked you for.");
    await press("Sign in");
    expect(sent(signIn)).toMatchObject({ address: "fenwick-doyle", to: ASKED });
    act(() => root.render(<PortalSignIn address="fenwick-doyle" firm={FIRM} to={ASKED} used />));
    expect(host.textContent).toContain("That link has been used, or has run out.");
  });

  it("is where every way of using a link ends", async () => {
    const show = (link: LinkOffer) => act(() => root.render(<PortalJoin address="fenwick-doyle" token={TOKEN} to={ASKED} firm={FIRM} link={link} />));
    signIn.mockResolvedValue(EMPTY_FORM);
    join.mockResolvedValue(EMPTY_FORM);
    newPassword.mockResolvedValue(EMPTY_FORM);
    show({ offer: "open" });
    await press("Set password and sign in");
    await press("I already have a password here");
    await press("Sign in");
    show({ offer: "yours", email: "ada@example.com" });
    await press("Add it and continue");
    show({ offer: "password", email: "ada@example.com" });
    await press("Set password and continue");
    for (const fn of [signIn, join, takeLink, newPassword]) expect(sent(fn)).toMatchObject({ address: "fenwick-doyle", token: TOKEN, to: ASKED });
  });
});

describe("a page that couldn't be read", () => {
  it("says so without the error's own words, and tries again", async () => {
    const retry = vi.fn();
    act(() => root.render(<PortalError error={new Error("relation portal_accounts does not exist")} retry={retry} />));
    expect(heading()).toBe("This page couldn't be shown");
    expect(host.textContent).not.toContain("portal_accounts");
    await press("Try again");
    expect(retry).toHaveBeenCalledOnce();
  });
});
