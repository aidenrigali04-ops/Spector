import { Suspense } from "react";
import { DRAWN_AHEAD } from "@/components/try/paths";
import { DemoScreen, DemoSkeleton } from "@/components/try/screen";

export const generateStaticParams = () => [...DRAWN_AHEAD];

export default function TryPage() {
  return (
    <Suspense fallback={<DemoSkeleton />}>
      <DemoScreen />
    </Suspense>
  );
}
