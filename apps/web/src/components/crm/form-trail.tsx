"use client";

import Link from "next/link";
import { ProductLogo } from "../brand/logos";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";

/** "Forms / Family law": the way back to the firm's forms. */
export function FormTrail({ name }: { name: string }) {
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href="/clients/forms" className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
          <ProductLogo product="clients" size={16} />
          Forms
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        {name}
      </li>
    </TopBarCrumbs>
  );
}
