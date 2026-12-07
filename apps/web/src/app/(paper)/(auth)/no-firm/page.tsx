import type { Metadata } from "next";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { title: "No firm yet" };

/** Signed in, but no firm has added this person yet: nothing in the app would be theirs to see. */
export default function NoFirmPage() {
  return (
    <div className="rounded-lg border border-line bg-paper p-8 shadow-xs max-sm:px-5 max-sm:py-6">
      <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">You&apos;re not part of a firm yet</h1>
      <p className="mt-1.5 text-sm text-muted">
        Spector opens once a firm adds you. Ask your firm&apos;s admin to invite you with this email address, then sign in again.
      </p>
      <div className="mt-6">
        <SignOutButton />
      </div>
    </div>
  );
}
