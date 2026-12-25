"use client";

import { ChipFace } from "@/components/composer/smart/chip-face";
import "@/components/composer/smart/smart.css";
import { useAppHref } from "@/components/shell/app-href";
import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { pageOf, piecesOf } from "@/lib/smart/chips";
import type { SentChip } from "@/lib/smart/sent";
import Link from "next/link";

/** A question's words with its names as they stood in the box. A record's name opens its own page. */
export function SentWords({ text, chips }: { text: string; chips: readonly SentChip[] }) {
  return <span data-smart="sent">{piecesOf(text, chips).map((piece, i) => (typeof piece === "string" ? piece : <SentName key={i} chip={piece} />))}</span>;
}

function SentName({ chip }: { chip: SentChip }) {
  const page = chip.member ? null : pageOf(chip);
  const appHref = useAppHref();
  const inside = (
    <>
      <span aria-hidden className="smart-chip-icon">
        <ChipFace chip={chip} side={chip.member ? "colleague" : null} />
      </span>
      <span className="smart-chip-label">{chip.label}</span>
    </>
  );
  return page ? (
    <Link href={appHref(page)} title={chip.label} className={cn("smart-chip", FOCUS_RING)}>
      {inside}
    </Link>
  ) : (
    <span title={chip.label} className="smart-chip">
      {inside}
    </span>
  );
}
