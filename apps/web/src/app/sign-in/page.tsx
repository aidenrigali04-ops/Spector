import { listSeedMembers } from "@spector/db";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { localDbFromEnv } from "@/lib/local-db";
import { localSignInAllowed } from "@/lib/member";
import { SignInList } from "./sign-in-list";

export const metadata: Metadata = { title: "Sign in" };

/** Local "Sign in as" (standalone, no sidebar). Not found unless the local database is on and the host is this computer. */
export default function SignInPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-12">
      <Suspense fallback={null}>
        <SignInGate />
      </Suspense>
    </main>
  );
}

async function SignInGate() {
  const env = process.env;
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  return <SignInList members={await listSeedMembers(db)} />;
}
