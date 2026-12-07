"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui-classic/button";

/** Reloads the page's data from the server. */
export function RetryButton() {
  const router = useRouter();
  return (
    <Button variant="primary" size="lg" className="px-4 text-small" onClick={() => router.refresh()}>
      <RotateCcw aria-hidden />
      Try again
    </Button>
  );
}
