"use client";

import { Zap } from "lucide-react";
import { useState, useTransition } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout } from "@/components/ui";
import { runTestCall } from "./actions";

/**
 * One button that proves the whole path: Specter calls the AI, and the run lands at the top of
 * this log. Success is a toast, since the new row says the rest; a failure stays until the next try.
 */
export function TestCall() {
  const { notify } = useShell();
  const [pending, start] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-2 max-sm:items-start">
      <Button
        variant="primary"
        loading={pending}
        onClick={() =>
          start(async () => {
            setFailure(null);
            const result = await runTestCall();
            if (result.ok) notify(result.message);
            else setFailure(result.message);
          })
        }
      >
        <Zap aria-hidden />
        Run a test call
      </Button>
      <div role="alert" className="max-w-[28rem] empty:hidden">
        {failure ? (
          <Callout tone="danger" className="text-sm">
            {failure}
          </Callout>
        ) : null}
      </div>
    </div>
  );
}
