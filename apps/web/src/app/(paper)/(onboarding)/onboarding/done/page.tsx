import { adNotes, adStates } from "@spector/core";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { signOut } from "@/app/(paper)/(auth)/sign-in/actions";
import { OnboardingTop } from "@/components/onboarding/onboarding-top";
import { PageDone } from "@/components/onboarding/page-done";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { SiteTheme } from "@/components/site/site-theme";
import { HOME_PATH } from "@/lib/site-routing";
import { siteUrl } from "@/lib/site-url";
import { ownProfile } from "@/server/member-profiles";
import { canStartTrial } from "@/server/trial";
import "@/components/site/site.css";

export const metadata: Metadata = { title: "Your page", robots: { index: false } };

/** The end of making a public page (S13): its link, then, for a lawyer, a look at the workspace behind it. */
export default function PageDonePage() {
  return (
    <Suspense fallback={null}>
      <KeepsEarly page>
        <Done />
      </KeepsEarly>
    </Suspense>
  );
}

async function Done() {
  await connection();
  const [view, trial] = await Promise.all([ownProfile(), canStartTrial()]);
  if (!view.slug || view.profile.visibility === "firm") redirect(HOME_PATH);
  const student = view.profile.lawStudent;
  const notes = adNotes(view.profile, adStates(view.admissions, view.profile.state));
  return (
    <>
      <SiteTheme />
      <div className="mx-auto w-full max-w-[1240px] px-5 pt-7 md:px-8">
        <OnboardingTop
          signOut={
            <form action={signOut}>
              <button type="submit" className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
                Sign out
              </button>
            </form>
          }
        />
      </div>
      <PageDone
        name={view.person.name}
        photo={view.photo}
        line={view.profile.headline}
        student={student}
        url={new URL(`/${student ? "interns" : "lawyers"}/${view.slug}`, siteUrl()).toString()}
        path={`/${student ? "interns" : "lawyers"}/${view.slug}`}
        state={view.live ? "live" : view.latest?.status === "pending" ? "waiting" : "saved"}
        bar={view.admissions.some((a) => a.status === "verified") ? "verified" : view.admissions.length > 0 ? "checking" : "none"}
        trial={trial}
        notes={notes.length}
        missing={notes.find((n) => n.id === "reach")?.says ?? null}
      />
    </>
  );
}
