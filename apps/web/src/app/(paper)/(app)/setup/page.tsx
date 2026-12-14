import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { firmSetup } from "@/server/firm-setup";
import { SetupSkeleton } from "./setup-skeleton";

export const metadata: Metadata = { title: "Set up your firm" };

/** Opens the guided setup at the first step not done yet, or at the first step when all are. */
export default function SetupPage() {
  return (
    <Suspense fallback={<SetupSkeleton />}>
      <NextStep />
    </Suspense>
  );
}

async function NextStep(): Promise<never> {
  const { progress } = await firmSetup();
  redirect(`/setup/${progress.next ?? "profile"}`);
}
