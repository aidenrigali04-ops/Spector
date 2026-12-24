import { CHECKS_OFF_COPY } from "@/lib/check-session";
import Link from "next/link";

/** Checks aren't open here yet: said wherever one is asked for, with somewhere to go. */
export function ChecksOff() {
  return (
    <>
      {CHECKS_OFF_COPY}{" "}
      <Link href="/coverage" className="text-cta-ink underline underline-offset-4 hover:text-ink">
        See what Spector checks
      </Link>
      .
    </>
  );
}
