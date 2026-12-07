import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, PasswordGate } from "../screens";

export const metadata: Metadata = { title: "Set or reset password" };

/** Set or reset a password (standalone, no sidebar). Not found without real sign-in. */
export default function PasswordPage() {
  return (
    <AuthPage>
      <Suspense fallback={null}>
        <PasswordGate />
      </Suspense>
    </AuthPage>
  );
}
