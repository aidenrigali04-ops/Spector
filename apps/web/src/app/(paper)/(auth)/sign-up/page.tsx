import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/app/(paper)/(auth)/sign-in/screens";
import { SignUpVisual } from "@/components/auth/auth-visual";
import { signUpIntent } from "@/lib/sign-up";
import { SignUpGate } from "./screens";

export const metadata: Metadata = { title: "Create account", robots: { index: false } };

/** Create account (standalone, no sidebar), then onboarding (S2). Until sign-up is open, the page says so. */
export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  return (
    <AuthPage
      visual={
        <Suspense fallback={null}>
          <Visual searchParams={searchParams} />
        </Suspense>
      }
    >
      <Suspense fallback={null}>
        <SignUpGate searchParams={searchParams} />
      </Suspense>
    </AuthPage>
  );
}

async function Visual({ searchParams }: Pick<PageProps<"/sign-up">, "searchParams">) {
  return <SignUpVisual intent={signUpIntent((await searchParams).intent)} />;
}
