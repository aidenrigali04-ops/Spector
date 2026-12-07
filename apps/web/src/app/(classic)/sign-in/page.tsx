import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, SignInGate } from "./screens";

export const metadata: Metadata = { title: "Sign in" };

/** Sign in (standalone, no sidebar). Not found unless the local database is on and the host is this computer. */
export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthPage>
      <Suspense fallback={null}>
        <SignInGate searchParams={searchParams} />
      </Suspense>
    </AuthPage>
  );
}
