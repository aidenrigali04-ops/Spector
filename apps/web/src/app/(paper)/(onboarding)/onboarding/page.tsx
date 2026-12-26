import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { signOut } from "@/app/(paper)/(auth)/sign-in/actions";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { memberPath, signUpIntent } from "@/lib/sign-up";
import { onboardingState } from "@/lib/onboarding";
import { OnboardingTop } from "@/components/onboarding/onboarding-top";

export const metadata: Metadata = { title: "Set up Spector", robots: { index: false } };

/**
 * Onboarding (S2): between sign-up and the dashboard. Only for a person with an account and no firm yet, while sign-up
 * is open: a member goes to the app, anyone else to sign-up.
 */
export default function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  return (
    <Suspense fallback={null}>
      <KeepsEarly page>
        <OnboardingGate searchParams={searchParams} />
      </KeepsEarly>
    </Suspense>
  );
}

async function OnboardingGate({ searchParams }: Pick<PageProps<"/onboarding">, "searchParams">) {
  await connection();
  const intent = signUpIntent((await searchParams).intent);
  const state = await onboardingState();
  if (state.kind === "member") redirect(memberPath(intent));
  if (state.kind !== "person") redirect("/sign-up");
  return (
    <OnboardingFlow
      intent={intent}
      person={{ name: state.person.name, email: state.person.email }}
      top={
        <OnboardingTop
          signOut={
            <form action={signOut}>
              <button type="submit" className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
                Sign out
              </button>
            </form>
          }
        />
      }
    />
  );
}
