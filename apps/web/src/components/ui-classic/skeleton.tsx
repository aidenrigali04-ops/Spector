import { cn } from "@/lib/cn";
import type { ComponentProps } from "react";

/**
 * A placeholder block while content loads. Pulses gently; still under reduced motion. Hidden from
 * screen readers: announce loading once on the container instead (e.g. aria-busy).
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-muted motion-reduce:animate-none", className)} {...props} />;
}
