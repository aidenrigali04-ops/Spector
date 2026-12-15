"use client";

import { agreementsHref, deskTitle, expiresSoon, money, turnText, until } from "@spector/core/agreements";
import { clsx } from "clsx";
import { PenLine } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { WaitingOnYou } from "@/server/agreements/desk";
import type { PreviewLine } from "@/server/docs/queries";
import { useShell } from "../shell/shell-context";
import { Button, buttonClass } from "../ui";
import { AgreementThumb, thumbParties } from "./agreement-thumb";

/*
 * "Waiting on you": what only the reader can move on, each saying why and what follows, with the one thing to do
 * about it. Signing opens their own signing page and brings them back to the agreement. Nothing waiting, no section.
 */

export function WaitingOnYouSection({
  items,
  total,
  previews,
  reader,
  now,
  timeZone,
}: {
  items: WaitingOnYou[];
  total: number;
  previews: Record<string, PreviewLine[]>;
  reader: { id: string; email: string };
  now: Date;
  timeZone: string;
}) {
  const heading = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={heading}>
      <div className="flex min-h-8 items-center gap-2">
        <h2 id={heading} className="mr-auto text-[15px] font-semibold text-ink">
          Waiting on you <span className="font-normal text-muted tabular-nums">· {total}</span>
        </h2>
        {total > items.length ? (
          <Link href={agreementsHref({ owner: "turn" })} className={buttonClass("ghost", "sm")}>
            Show all
          </Link>
        ) : null}
      </div>
      <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3.5 lg:grid-cols-2">
        {items.map((a, i) => (
          <WaitingCard key={a.id} agreement={a} first={i === 0} lines={previews[a.id] ?? []} reader={reader} now={now} timeZone={timeZone} />
        ))}
      </ul>
    </section>
  );
}

function WaitingCard({
  agreement: a,
  first,
  lines,
  reader,
  now,
  timeZone,
}: {
  agreement: WaitingOnYou;
  /** The one at the top: its button is the blue one. */
  first: boolean;
  lines: PreviewLine[];
  reader: { id: string; email: string };
  now: Date;
  timeZone: string;
}) {
  const asker = a.asked_by ?? "A colleague";
  const why =
    a.why === "sign" ? turnText(a, reader.email) : a.why === "approval" ? `${asker} asked for your approval before it's sent` : `${asker} asked for changes before it's sent`;
  const href = `/agreements/${a.id}`;
  return (
    <li className={clsx("flex gap-4 rounded-lg border bg-card p-3.5", first ? "border-cta-line" : "border-line")}>
      <Link href={href} tabIndex={-1} aria-hidden className="block h-[112px] w-[88px] shrink-0 overflow-hidden rounded-sm border border-line-strong max-[420px]:hidden">
        <AgreementThumb lines={lines} parties={thumbParties(a.recipients)} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="truncate text-sm font-medium text-ink" title={a.title}>
          <Link href={href} className="hover:underline">
            {deskTitle(a)}
          </Link>
        </h3>
        <p className="truncate text-xs leading-5 text-muted">{filing(a)}</p>
        <p className="mt-0.5 text-sm text-cta-ink">
          {why}
          {expiresSoon(a, now) ? <span className="text-warn"> · expires {until(a.expires_at!, now, timeZone)}</span> : null}
        </p>
        {a.note ? (
          <p className="truncate text-xs leading-5 text-ink-2" title={a.note}>
            “{a.note}”
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {a.why === "sign" ? (
            <>
              <SignFromDesk agreement={a} email={reader.email} primary={first} />
              <Link href={href} className={buttonClass("secondary")}>
                Open
              </Link>
            </>
          ) : (
            <Link href={href} className={buttonClass(first ? "primary" : "secondary")}>
              {a.why === "approval" ? "Review and approve" : "Make the changes"}
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}

/** Straight to the reader's own signing page. The link is asked for when it's wanted, never written into the desk. */
function SignFromDesk({ agreement: a, email, primary }: { agreement: WaitingOnYou; email: string; primary: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [opening, open] = useTransition();
  const mine = a.recipients.find((r) => r.email.toLowerCase() === email.toLowerCase());
  return (
    <Button
      variant={primary ? "primary" : "secondary"}
      loading={opening}
      onClick={() =>
        open(async () => {
          const r = await agreementAction("get_my_signing_link", { agreement_id: a.id });
          if (!r.ok) {
            notify(r.message);
            router.refresh();
            return;
          }
          router.push(`${(r.data as { link_path: string }).link_path}?from=spector`);
        })
      }
    >
      <PenLine aria-hidden />
      {mine?.role === "approver" ? "Approve now" : "Sign now"}
    </Button>
  );
}

/** Where an agreement is filed and what it's worth: "Bellhaven Marine Supply Inc. · Lease renewal · $2,500". */
export const filing = (a: { client_name: string; matter_title: string | null; value_cents: number | null; currency: string }) =>
  [a.client_name, a.matter_title, a.value_cents !== null ? money(a.value_cents, a.currency) : null].filter(Boolean).join(" · ");
