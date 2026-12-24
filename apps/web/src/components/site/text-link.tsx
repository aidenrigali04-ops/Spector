import Link from "next/link";
import type { ReactNode } from "react";

const link = "font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta";
export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className={link}>
    {children}
  </Link>
);
/** To a page that isn't ours: a rule, a court order. */
export const SourceLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} className={link}>
    {children}
  </a>
);
