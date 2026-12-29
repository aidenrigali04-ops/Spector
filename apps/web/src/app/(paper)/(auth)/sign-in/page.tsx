import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage, SignInGate } from "./screens";
import { KeepsEarly } from "@/components/shell/keeps-early";

export const metadata: Metadata = { title: "Sign in" };

/** Sign in (standalone, no sidebar). Not found unless the local database is on and the host is this computer. */
export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthPage>
      <Suspense fallback={null}>
        <KeepsEarly>
          <SignInGate searchParams={searchParams} />
        </KeepsEarly>
      </Suspense>
    </AuthPage>
  );
}
