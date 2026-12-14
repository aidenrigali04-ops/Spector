import { Suspense } from "react";
import { HomeSetup } from "@/components/setup/home-setup";
import { CheckWorkspace } from "@/components/shell/check-workspace";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

/**
 * The home page: the chat-first check workspace. Open to a visitor too (owner, 2026-12-06: the dashboard is free).
 * Owners and admins of a firm still setting up see its checklist under the composer.
 */
export default function Home() {
  return (
    <>
      <Suspense fallback={null}>
        <WithMember>
          <CheckWorkspace
            nav={navFeatures(process.env)}
            below={
              <Suspense fallback={null}>
                <HomeSetup />
              </Suspense>
            }
          />
        </WithMember>
      </Suspense>
    </>
  );
}
