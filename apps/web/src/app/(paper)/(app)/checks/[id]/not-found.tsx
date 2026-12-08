import type { Metadata } from "next";
import { MessageScreen } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Check not found" };

/** `/checks/<id>` for a check this computer's store doesn't have. */
export default function CheckNotFound() {
  return (
    <>
      {withMember(
        <MessageScreen
          title="This check wasn't found"
          line="Checks are kept on the computer that ran them."
          nav={navFeatures(process.env)}
          history
        />,
      )}
    </>
  );
}
