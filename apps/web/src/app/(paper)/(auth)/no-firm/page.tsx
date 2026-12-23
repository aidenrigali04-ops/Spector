import type { Metadata } from "next";
import { AuthCard, AuthPage } from "../sign-in/screens";
import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = { title: "No firm yet" };

/** Signed in, but no firm has added this person yet: nothing in the app would be theirs to see. */
export default function NoFirmPage() {
  return (
    <AuthPage>
      <AuthCard
        title="You're not part of a firm yet"
        lead="Spector opens once a firm adds you. Ask your firm's admin to invite you with this email address, then sign in again."
      >
        <div>
          <SignOutButton />
        </div>
      </AuthCard>
    </AuthPage>
  );
}
