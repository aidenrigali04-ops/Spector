import type { SignUpIntent } from "../sign-in/real-actions";

/** Sign-up's heading and the line under it (S2), for a new workspace or for claiming a profile (S5 adds its steps). */
export function signUpHeading(intent: SignUpIntent): { title: string; lead: string } {
  return intent === "claim"
    ? { title: "Claim your free profile", lead: "Start with your account. Your profile and Spector are set up next, in about two minutes." }
    : { title: "Create your Spector account", lead: "Free to start. Next, a few questions set Spector up for your practice." };
}

export const LOCAL_SIGN_UP_NOTE =
  "Local testing: no email or password on this computer. Real sign-up emails a code and asks for a password.";
export const LOCAL_TAKEN_COPY = "That email already has an account here. Sign in instead.";
