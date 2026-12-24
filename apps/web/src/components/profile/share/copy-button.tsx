"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui";

/** Copies something, says so on the button for a moment, and says what to do instead when the browser won't. */
export function CopyButton({ copy, children, done, failed, ...props }: Omit<ButtonProps, "onClick" | "children"> & { copy: () => Promise<void>; children: string; done: string; failed: string }) {
  const [state, setState] = useState<"no" | "yes" | "failed">("no");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const press = async () => {
    window.clearTimeout(timer.current);
    try {
      await copy();
      setState("yes");
      timer.current = window.setTimeout(() => setState("no"), 2400);
    } catch {
      setState("failed");
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button {...props} onClick={press}>
        {state === "yes" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {state === "yes" ? "Copied" : children}
      </Button>
      <span role="status" className={state === "failed" ? "text-sm text-danger" : "sr-only"}>
        {state === "yes" ? done : state === "failed" ? failed : ""}
      </span>
    </span>
  );
}
