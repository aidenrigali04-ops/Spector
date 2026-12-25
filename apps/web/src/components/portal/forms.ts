import { PASSWORD_MIN, PASSWORD_MISSING_COPY, PASSWORD_RULE_COPY, PASSWORD_SHORT_COPY, TOO_MANY_COPY, UNAVAILABLE_COPY } from "@/app/(paper)/(auth)/sign-in/sign-in-copy";

/** What the portal's forms (sign in, use a link, choose a new password with one) say, and what they come back with. */
export interface PortalFormState {
  /** What was typed, to have it there still. Never the password. */
  email: string;
  error: { field: "email" | "password" | null; message: string } | null;
  /** The link doesn't open any more. */
  closed?: true;
}
export const EMPTY_FORM: PortalFormState = { email: "", error: null };

export { PASSWORD_MIN, PASSWORD_RULE_COPY };
/** Longer than anyone types: a bound on the work a request can ask for. */
export const PORTAL_PASSWORD_MAX = 200;

export const PORTAL_COPY = {
  email: "Enter your email address, like name@company.com.",
  passwordMissing: PASSWORD_MISSING_COPY,
  passwordShort: PASSWORD_SHORT_COPY,
  passwordLong: `Use ${PORTAL_PASSWORD_MAX} characters or fewer.`,
  passwordIsEmail: "Choose a password that isn't your email address.",
  used: "You've used that password here before. This link needs a new one.",
  wrong: "That email and password don't match. Check them and try again, or ask the firm for a new link.",
  otherEmail: "This link was made for a different email address. Check which one the firm has for you.",
  limited: TOO_MANY_COPY,
  unavailable: UNAVAILABLE_COPY,
} as const;
