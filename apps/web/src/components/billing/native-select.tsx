import { clsx } from "clsx";
import { fieldClass } from "@/components/ui";

/** A native select in the kit's field style: forms with many small choices (kind, timekeeper, terms) stay quick by keyboard. */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select {...props} className={clsx(fieldClass, "h-8 px-2 text-sm", className)} />;
}
