// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The real sign-in form in the browser: the email step, then the code step (paste, keyboard, focus, a new code
 * after a minute, another email). The server actions are stood in for; actions.ts is tested in real-sign-in.test.tsx.
 */

type State = import("./actions").CodeFormState;
const sendSignInCode = vi.fn(async (_prev: State, form: FormData): Promise<State> => ({ step: "code", email: String(form.get("email")), sent: 1 }));
const resendSignInCode = vi.fn(async (prev: State): Promise<State> => (prev.step === "code" ? { ...prev, sent: prev.sent + 1, notice: "We sent a new code." } : prev));
const verifySignInCode = vi.fn(async (prev: State): Promise<State> => ({ ...prev, error: "That code is wrong or has expired." }) as State);
vi.mock("./actions", () => ({ sendSignInCode, resendSignInCode, verifySignInCode }));

const { EmailCodeForm, codeDigits, RESEND_WAIT_SECONDS } = await import("./email-code-form");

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

function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<EmailCodeForm />));
  return host;
}

const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const button = (text: RegExp) => [...document.querySelectorAll("button")].find((b) => text.test(b.textContent ?? ""))!;

/** Submits as the browser would: the form's data plus the button pressed. */
async function submit(by?: HTMLButtonElement) {
  const form = document.querySelector("form")!;
  // jsdom ignores a button's formnovalidate (browsers honour it): the form skips validation for such a button here.
  form.noValidate = Boolean(by?.formNoValidate);
  expect(by?.formNoValidate ?? false).toBe(Boolean(by));
  await act(async () => {
    form.requestSubmit(by);
  });
}

async function toCodeStep() {
  mount();
  input("sign-in-email").value = "sam@example.com";
  await submit();
}

describe("the email step", () => {
  it("is focused on arrival, fills from the browser, and says what happens next", () => {
    const host = mount();
    const email = input("sign-in-email");
    expect(document.activeElement).toBe(email);
    expect(email.type).toBe("email");
    expect(email.autocomplete).toBe("email");
    expect(email.required).toBe(true);
    expect(host.textContent).toContain("We'll email you a code to sign in.");
  });
});

describe("the code step", () => {
  it("is a numeric one-time-code field, focused, with the email named", async () => {
    await toCodeStep();
    expect(sendSignInCode).toHaveBeenCalledTimes(1);
    const code = input("sign-in-code");
    expect(document.activeElement).toBe(code);
    expect(code.getAttribute("inputmode")).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    expect(code.getAttribute("aria-describedby")).toBe("sign-in-sent");
    expect(document.getElementById("sign-in-sent")!.textContent).toContain("sam@example.com");
    // Enter in the field signs in: "Sign in" is the form's first submit button.
    expect(document.querySelector("form button[type=submit]")!.textContent).toBe("Sign in");
  });

  it("keeps a pasted code's digits only, up to 10", async () => {
    expect(codeDigits("123 456")).toBe("123456");
    expect(codeDigits("Code: 12-34-56")).toBe("123456");
    expect(codeDigits("123456789012")).toBe("1234567890");
    await toCodeStep();
    const code = input("sign-in-code");
    act(() => {
      code.value = "123 456";
      code.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(code.value).toBe("123456");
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

  it("offers a new code after a minute, then waits again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await toCodeStep();
    const resend = button(/Send a new code/);
    expect(resend.disabled).toBe(true);
    expect(resend.textContent).toBe(`Send a new code in ${RESEND_WAIT_SECONDS}s`);
    await act(async () => {
      vi.advanceTimersByTime(RESEND_WAIT_SECONDS * 1000);
    });
    expect(resend.disabled).toBe(false);
    expect(resend.textContent).toBe("Send a new code");
    await submit(resend);
    expect(resendSignInCode).toHaveBeenCalledTimes(1);
    expect(verifySignInCode).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')!.textContent).toBe("We sent a new code.");
    expect(button(/Send a new code/).disabled).toBe(true);
  });

  it("goes back to the email step with the email kept, sending nothing", async () => {
    await toCodeStep();
    await submit(button(/Use another email/));
    expect(verifySignInCode).not.toHaveBeenCalled();
    const email = input("sign-in-email");
    expect(email.value).toBe("sam@example.com");
    expect(document.activeElement).toBe(email);
  });
});
