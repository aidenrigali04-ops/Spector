import { Suspense } from "react";
import { DemoScreen, DemoSkeleton } from "@/components/try/screen";

export default function TryPage() {
  return (
    <Suspense fallback={<DemoSkeleton />}>
      <DemoScreen />
    </Suspense>
  );
}
