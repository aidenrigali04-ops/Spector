import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckScreen } from "@/components/shell/check-screen";

export const metadata: Metadata = { title: "Check" };

/** One check at its own address: a refresh reconnects to the same run; a finished one replays. */
export default function CheckPage({ params }: PageProps<"/checks/[id]">) {
  return (
    <>
      <Suspense fallback={null}>
        <CheckScreen params={params} />
      </Suspense>
    </>
  );
}
