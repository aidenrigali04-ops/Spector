import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/app/(paper)/(auth)/sign-in/screens";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { SignUpGate } from "./screens";

export const metadata: Metadata = { title: "Create account", robots: { index: false } };

/** Create account (standalone, no sidebar), then onboarding (S2). Until sign-up is open, the page says so. */
export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return (
    <AuthPage>
      <Suspense fallback={null}>
        <KeepsEarly>
          <SignUpGate searchParams={searchParams} />
        </KeepsEarly>
      </Suspense>
    </AuthPage>
  );
}
