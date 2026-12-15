"use client";

import { deskState, deskTitle, type DeskTone } from "@spector/core/agreements";
import { clsx } from "clsx";
import Link from "next/link";
import type { AgreementRow } from "@/server/agreements/queries";
import type { PreviewLine } from "@/server/docs/queries";
import { AgreementThumb, thumbParties } from "./agreement-thumb";
import { AgreementRowMenu } from "./agreements-table";
import { filing } from "./desk-waiting";

/* Recent agreements as pages on the desk: each its first lines and who signs, its name, whose it is, where it stands. */

const TONE: Record<DeskTone, string> = {
  neutral: "bg-surface text-ink-2",
  blue: "bg-cta-soft text-cta-ink",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  muted: "bg-surface text-muted",
};

export function AgreementCards({
  agreements,
  previews,
  reader,
  now,
  timeZone,
}: {
  agreements: AgreementRow[];
  previews: Record<string, PreviewLine[]>;
  reader: { id: string };
  now: Date;
  timeZone: string;
}) {
  return (
    <ul aria-label="Agreements" className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-5">
      {agreements.map((a) => {
        const state = deskState(a, reader, now, timeZone);
        const filed = filing(a);
        return (
          <li key={a.id} className="group relative flex min-w-0 flex-col">
            <span
              aria-hidden
              className="flex h-32 justify-center overflow-hidden rounded-md border border-transparent bg-desk pt-3.5 transition-[border-color] duration-[var(--dur-fast)] group-hover:border-cta-line group-has-[[data-card]:focus-visible]:border-cta"
            >
              <span className="block h-36 w-[112px] overflow-hidden rounded-t-sm shadow-raise ring-1 ring-line">
                <AgreementThumb lines={previews[a.id] ?? []} parties={[]} />
              </span>
            </span>
            <div className="mt-2 flex items-start gap-1">
              <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={a.title}>
                {/* The whole card opens it; the menu sits above. */}
                <Link data-card href={`/agreements/${a.id}`} className="outline-none after:absolute after:inset-0 after:rounded-md">
                  {deskTitle(a)}
                </Link>
              </h3>
              <span className="relative z-[1] -my-1.5 -mr-1.5">
                <AgreementRowMenu agreement={a} className="pointer-fine:opacity-0" />
              </span>
            </div>
            {/* Two lines: the same letter to the same client is told apart by its matter. */}
            <p className="line-clamp-2 text-xs leading-[18px] text-muted" title={filed}>
              {filed}
            </p>
            <p className="mt-1.5 flex items-center gap-1.5">
              <span className={clsx("inline-flex h-5 max-w-full items-center truncate rounded-full px-2 text-[11px] font-medium whitespace-nowrap", TONE[state.tone])}>{state.text}</span>
              <SignedMarks agreement={a} />
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** One small line per signer, solid once they've signed: how far it's gone, at a glance. Said in words for a reader. */
function SignedMarks({ agreement: a }: { agreement: AgreementRow }) {
  const parties = thumbParties(a.recipients);
  if (parties.length < 2 || (a.status !== "sent" && a.status !== "viewed")) return null;
  const signed = parties.filter((p) => p.signed).length;
  return (
    <span role="img" aria-label={`${signed} of ${parties.length} signed`} title={`${signed} of ${parties.length} signed`} className="flex gap-[3px]">
      {parties.map((p) => (
        <span key={p.key} className={clsx("h-1 w-3 rounded-full", p.signed ? "bg-ok" : "bg-line-strong")} />
      ))}
    </span>
  );
}
