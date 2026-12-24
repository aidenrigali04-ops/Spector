import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HomeSetup } from "@/components/setup/home-setup";
import { FirstQuestion } from "@/components/site/first-question";
import { CheckWorkspace } from "@/components/shell/check-workspace";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { homeScope } from "@/lib/home-scope";
import { onboardingState } from "@/lib/onboarding";

/**
 * The workspace's home (`/dashboard`; `/` is the landing page): the chat-first check workspace. Open to a visitor too (owner, 2026-12-06: the dashboard is free).
 * Owners and admins of a firm still setting up see its checklist under the composer. `?client=` or `?matter=` names
 * what the next chat is about, so a record's Chat survives a reload and Back (D1).
 */
export default function Home({ searchParams }: PageProps<"/dashboard">) {
  return (
    <>
      <Suspense fallback={null}>
        <WithMember>
          <HomeWorkspace searchParams={searchParams} />
          {/* A question typed on the landing page before sign-up waits in the composer (S2). */}
          <FirstQuestion />
        </WithMember>
      </Suspense>
    </>
  );
}

async function HomeWorkspace({ searchParams }: { searchParams: PageProps<"/dashboard">["searchParams"] }) {
  // An account with no firm yet has no workspace to show: they finish onboarding first (S2).
  if ((await onboardingState()).kind === "person") redirect("/onboarding");
  const scope = await homeScope(await searchParams);
  return (
    <CheckWorkspace
      nav={navFeatures(process.env)}
      scope={scope}
      below={
        <Suspense fallback={null}>
          <HomeSetup />
        </Suspense>
      }
    />
  );
}
