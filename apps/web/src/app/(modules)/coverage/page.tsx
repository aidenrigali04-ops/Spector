import type { Metadata } from "next";
import { CoverageBody } from "@/components/coverage/coverage-body";
import { PageFrame } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";
import { coverageFacts } from "@/lib/coverage-facts";

export const metadata: Metadata = { title: "What Spector checks" };

/** What is checked, what isn't, and the limits. Open to a visitor: it reads settings, never the database. */
export default function Page() {
  return (
    <>
      {withMember(
        <PageFrame title="What Spector checks" nav={navFeatures(process.env)}>
          <CoverageBody {...coverageFacts(process.env)} />
        </PageFrame>,
      )}
    </>
  );
}
