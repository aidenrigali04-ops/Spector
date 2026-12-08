import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, SignUpGate } from "@/app/(paper)/(auth)/sign-in/screens";

export const metadata: Metadata = { title: "Create account" };

/** Create account (standalone, no sidebar): the planned form only. Not found wherever /sign-in is. */
export default function SignUpPage() {
  return (
    <AuthPage>
      <Suspense fallback={null}>
        <SignUpGate />
      </Suspense>
    </AuthPage>
  );
}
