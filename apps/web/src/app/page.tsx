import { Suspense } from "react";
import { CheckWorkspace } from "@/components/shell/check-workspace";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { MemberProvider } from "@/components/shell/member-block";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn, requireMember } from "@/lib/member";

/** The home page: the chat-first check workspace. With the local firm database on, signed-in members only. */
export default function Home() {
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={null}>
        <SignedInWorkspace />
      </Suspense>
    </>
  );
}

async function SignedInWorkspace() {
  const nav = navFeatures(process.env);
  if (!foundationOn(process.env)) return <CheckWorkspace nav={nav} />;
  const { name, role, firmName } = await requireMember();
  return (
    <MemberProvider member={{ name, role, firmName }}>
      <CheckWorkspace nav={nav} />
    </MemberProvider>
  );
}
