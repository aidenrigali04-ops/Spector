import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, PasswordGate } from "../screens";
import { KeepsEarly } from "@/components/shell/keeps-early";

export const metadata: Metadata = { title: "Set or reset password" };

/** Set or reset a password (standalone, no sidebar). Not found without real sign-in. */
export default function PasswordPage() {
  return (
    <AuthPage>
      <Suspense fallback={null}>
        <KeepsEarly>
          <PasswordGate />
        </KeepsEarly>
      </Suspense>
    </AuthPage>
  );
}
