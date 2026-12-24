// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The real sign-in forms in the browser: email and password, then the code (paste, keyboard, focus, a new code after
 * a minute, another email); and set or reset a password (the rule up front, the new password kept through a wrong
 * code). The server actions are stood in for; real-actions.ts is tested in real-sign-in.test.tsx.
 */

type SignIn = import("./real-actions").SignInState;
type Reset = import("./real-actions").PasswordState;
const checkPassword = vi.fn(async (_p: SignIn, form: FormData): Promise<SignIn> => ({
  step: "code",
  email: String(form.get("email")),
  sent: 1,
}));
const resendSignInCode = vi.fn(async (prev: SignIn): Promise<SignIn> =>
  prev.step === "code" ? { ...prev, sent: prev.sent + 1, notice: "We sent a new code." } : prev,
);
const verifySignInCode = vi.fn<(prev: SignIn, form: FormData) => Promise<SignIn>>(
  async (prev) => ({ ...prev, error: "That code is wrong or has expired." }) as SignIn,
);
const sendPasswordCode = vi.fn(async (_p: Reset, form: FormData): Promise<Reset> => ({
  step: "code",
  email: String(form.get("email")),
  sent: 1,
}));
const resendPasswordCode = vi.fn(async (prev: Reset): Promise<Reset> => prev);
const setPasswordWithCode = vi.fn<(prev: Reset, form: FormData) => Promise<Reset>>(
  async (prev) => ({ ...prev, error: "That code is wrong or has expired." }) as Reset,
);
vi.mock("./real-actions", () => ({
  checkPassword,
  resendSignInCode,
  verifySignInCode,
  sendPasswordCode,
  resendPasswordCode,
  setPasswordWithCode,
}));

const { SignInForm } = await import("./sign-in-form");
const { PasswordForm } = await import("./password-form");
const { codeDigits, RESEND_WAIT_SECONDS } = await import("./form-parts");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
  vi.useRealTimers();
});

function mount(ui: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  return host;
}

const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const button = (text: RegExp) =>
  [...document.querySelectorAll("button")].find((b) => text.test(b.textContent ?? ""))!;
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    // React tracks the value it last set; this is how a test types into a controlled field.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

/** Submits as the browser would: the form's data plus the button pressed. */
async function submit(by?: HTMLButtonElement) {
  const form = document.querySelector("form")!;
  // jsdom ignores a button's formnovalidate (browsers honour it): the form skips validation for such a button here.
  form.noValidate = Boolean(by?.formNoValidate);
  await act(async () => {
    by?.click();
    if (!by) form.requestSubmit();
  });
}

async function toCodeStep() {
  mount(<SignInForm />);
  input("sign-in-email").value = "sam@example.com";
  input("sign-in-password").value = "correct horse battery";
  await submit();
}

describe("sign in: email and password", () => {
  it("is focused on arrival, fills from the browser's saved password, and offers setting one", () => {
    const host = mount(<SignInForm />);
    const email = input("sign-in-email");
    expect(document.activeElement).toBe(email);
    expect(email.autocomplete).toBe("username");
    const password = input("sign-in-password");
    expect(password.type).toBe("password");
    expect(password.autocomplete).toBe("current-password");
    expect(host.querySelector('a[href="/sign-in/password"]')!.textContent).toBe(
      "Set or reset password",
    );
    expect(host.textContent).toContain("We'll then email you a code");
  });

  it("Show reveals the password and Hide covers it again", () => {
    mount(<SignInForm />);
    const toggle = button(/^Show$/);
    act(() => toggle.click());
    expect(input("sign-in-password").type).toBe("text");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    act(() => toggle.click());
    expect(input("sign-in-password").type).toBe("password");
  });

  it("sends the email and password, then opens the code step", async () => {
    await toCodeStep();
    expect(checkPassword).toHaveBeenCalledTimes(1);
    const sent = checkPassword.mock.calls[0]![1];
    expect([sent.get("email"), sent.get("password")]).toEqual([
      "sam@example.com",
      "correct horse battery",
    ]);
  });

  it("shows Google and Microsoft over the email, and not once a code is on its way", async () => {
    await toCodeStep();
    expect(button(/Google|Microsoft/)).toBeUndefined();
    await submit(button(/Use another email/));
    expect(button(/Google/).disabled).toBe(true);
    expect(button(/Microsoft/).disabled).toBe(true);
  });
});

describe("sign in: the code", () => {
  it("is a numeric one-time-code field, focused, with the email named; Enter signs in", async () => {
    await toCodeStep();
    const code = input("sign-in-code");
    expect(document.activeElement).toBe(code);
    expect(code.getAttribute("inputmode")).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    expect(code.getAttribute("aria-describedby")).toBe("sign-in-sent");
    expect(document.getElementById("sign-in-sent")!.textContent).toContain("sam@example.com");
    expect(document.querySelector("form button[type=submit]")!.textContent).toBe("Sign in");
  });

  it("keeps a code's digits: joined when split, the first 6 to 10 digit run of a pasted sentence", async () => {
    expect(codeDigits("123 456")).toBe("123456");
    expect(codeDigits("12-34-56")).toBe("123456");
    expect(codeDigits("Your code 123456 expires in 60 minutes")).toBe("123456");
    expect(codeDigits("123456789012")).toBe("1234567890");
    await toCodeStep();
    const code = input("sign-in-code");
    type(code, "Code: 987654. It expires in 60 minutes.");
    expect(code.value).toBe("987654");
  });

  it("shows a wrong code's error on the field, and focuses it again", async () => {
    await toCodeStep();
    input("sign-in-code").value = "111111";
    await submit();
    expect(verifySignInCode).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("wrong or has expired");
    const code = input("sign-in-code");
    expect(code.getAttribute("aria-invalid")).toBe("true");
    expect(code.getAttribute("aria-describedby")).toBe("sign-in-error sign-in-sent");
    expect(document.activeElement).toBe(code);
  });

  it("offers a new code after a minute; while it is sent, only that button is busy", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await toCodeStep();
    const resend = button(/Send a new code/);
    expect(resend.disabled).toBe(true);
    expect(resend.textContent).toBe(`Send a new code in ${RESEND_WAIT_SECONDS}s`);
    await act(async () => {
      vi.advanceTimersByTime(RESEND_WAIT_SECONDS * 1000);
    });
    expect(resend.textContent).toBe("Send a new code");
    let finish: (s: SignIn) => void = () => {};
    resendSignInCode.mockImplementationOnce(
      (prev) => new Promise<SignIn>((resolve) => (finish = (s) => resolve(s ?? prev))),
    );
    await submit(resend);
    expect(document.querySelector("form button[type=submit]")!.textContent).toBe("Sign in");
    await act(async () =>
      finish({ step: "code", email: "sam@example.com", sent: 2, notice: "We sent a new code." }),
    );
    expect(verifySignInCode).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')!.textContent).toBe("We sent a new code.");
    expect(button(/Send a new code/).disabled).toBe(true);
  });

  it("goes back with the email kept and the password field focused, sending nothing", async () => {
    await toCodeStep();
    await submit(button(/Use another email/));
    expect(verifySignInCode).not.toHaveBeenCalled();
    expect(input("sign-in-email").value).toBe("sam@example.com");
    expect(document.activeElement).toBe(input("sign-in-password"));
  });
});

describe("set or reset a password", () => {
  async function toResetCode() {
    mount(<PasswordForm />);
    input("sign-in-email").value = "new@example.com";
    await submit();
  }

  it("shows the rule up front and asks only for an email", () => {
    const host = mount(<PasswordForm />);
    expect(host.textContent).toContain("At least 12 characters.");
    expect(document.getElementById("sign-in-password")).toBeNull();
    expect(document.activeElement).toBe(input("sign-in-email"));
    expect(host.querySelector('a[href="/sign-in"]')).not.toBeNull();
  });

  it("then the code and a new password: new-password, at least 12, the rule linked to the field", async () => {
    await toResetCode();
    expect(sendPasswordCode).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input("sign-in-code"));
    const password = input("sign-in-password");
    expect(password.autocomplete).toBe("new-password");
    expect(password.minLength).toBe(12);
    expect(password.getAttribute("aria-describedby")).toContain("sign-in-rule");
    expect(document.getElementById("sign-in-rule")!.textContent).toContain(
      "At least 12 characters.",
    );
    expect(document.getElementById("sign-in-sent")!.textContent).toContain(
      "If new@example.com has an account",
    );
  });

  it("keeps the new password through a wrong code, so only the code is typed again", async () => {
    await toResetCode();
    input("sign-in-code").value = "111111";
    type(input("sign-in-password"), "a long new pass phrase");
    await submit();
    expect(setPasswordWithCode).toHaveBeenCalledTimes(1);
    expect(setPasswordWithCode.mock.calls[0]![1].get("password")).toBe("a long new pass phrase");
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("wrong or has expired");
    expect(input("sign-in-password").value).toBe("a long new pass phrase");
    expect(input("sign-in-code").value).toBe("");
    expect(document.activeElement).toBe(input("sign-in-code"));
  });
});
