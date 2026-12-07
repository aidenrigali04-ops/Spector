import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { serverEnv } from "@/lib/env";
import { safeNext } from "@/lib/supabase-config";
import { createSupabase } from "@/server/supabase";
import { SignInFlow } from "./sign-in-flow";
import type { SignInState } from "./state";
import { factorStep } from "./steps";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <Suspense fallback={<SignInSkeleton />}>
      <SignIn searchParams={searchParams} />
    </Suspense>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const supabase = await createSupabase();
  const { data } = await supabase.auth.getClaims();
  // Signed in with the email code already (a link from the email, or a reload): go on to the second step.
  const initial: SignInState = data?.claims ? await factorStep(supabase) : { step: "email" };
  const env = serverEnv();
  return (
    <SignInFlow
      initial={initial}
      next={safeNext(params.next)}
      linkExpired={params.link === "expired"}
      devMailbox={env.SPECTER_ENV === "development" ? env.SPECTER_DEV_MAILBOX_URL : undefined}
    />
  );
}

function SignInSkeleton() {
  return (
    <div className="rounded-lg border border-line bg-paper p-8 shadow-xs">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="mt-3 h-4 w-64" />
      <Skeleton className="mt-8 h-10 w-full" />
      <Skeleton className="mt-4 h-10 w-full" />
    </div>
  );
}
