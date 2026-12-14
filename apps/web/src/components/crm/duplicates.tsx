"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { dismissDuplicate, undoDismissDuplicate } from "@/app/(paper)/(app)/clients/merge-actions";
import type { DuplicatePair, DuplicateReason, MergeObject } from "@/server/crm/merge";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, EmptyState, Skeleton, TBody, TD, TH, THead, Table } from "../ui";
import { useListHref } from "./list-memory";
import { MergeSheet, type Merged } from "./merge-sheet";
import { recordHref } from "./record-actions";

/*
 * Manage duplicates, as HubSpot's (Task 33): the firm's suggested pairs of clients or people, each with why it was
 * suggested, Review (the merge sheet) and Not duplicates (with Undo). A pair marked as not duplicates leaves the
 * list for everyone in the firm.
 */

const REASON: Record<DuplicateReason, string> = { name: "Same name", domain: "Same website", email: "Same email", phone: "Same phone" };
export const reasonsText = (reasons: readonly DuplicateReason[]) => reasons.map((r) => REASON[r]).join(", ");

const pairKey = (p: DuplicatePair) => `${p.a.id}:${p.b.id}`;

/** "Clients / Manage duplicates" or "Clients / People / Manage duplicates": back to the list as it was left. */
export function DuplicatesCrumbs({ object }: { object: MergeObject }) {
  const clients = useListHref("clients");
  const people = useListHref("people");
  const crumb = "flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink";
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href={clients} className={crumb}>
          <ProductLogo product="clients" size={16} />
          Clients
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      {object === "person" ? (
        <>
          <li className="shrink-0">
            <Link href={people} className={crumb}>
              People
            </Link>
          </li>
          <li aria-hidden className="text-muted">
            /
          </li>
        </>
      ) : null}
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        Manage duplicates
      </li>
    </TopBarCrumbs>
  );
}

export function DuplicatesSkeleton() {
  return (
    <div className="flex flex-col gap-2 px-4 py-4 md:px-6" aria-label="Loading duplicates">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

export function DuplicatesList({ object, pairs: given, limited, timeZone }: { object: MergeObject; pairs: DuplicatePair[]; limited: boolean; timeZone: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [pairs, setPairs] = useState(given);
  const [seen, setSeen] = useState(given);
  const [reviewing, setReviewing] = useState<DuplicatePair | null>(null);
  // A fresh read of the list is the truth.
  if (given !== seen) {
    setSeen(given);
    setPairs(given);
  }
  const noun = object === "client" ? "clients" : "people";

  const dismiss = async (pair: DuplicatePair) => {
    const at = pairs.indexOf(pair);
    setPairs((ps) => ps.filter((p) => p !== pair));
    const input = { object, a: pair.a.id, b: pair.b.id };
    const result = await dismissDuplicate(input).catch(() => ({ ok: false as const, message: "Couldn't reach Spector. Check your connection and try again." }));
    if (!result.ok) {
      setPairs((ps) => [...ps.slice(0, at), pair, ...ps.slice(at)]);
      notify(result.message, { tone: "danger" });
      return;
    }
    notify(`${pair.a.name} and ${pair.b.name} marked as not duplicates`, {
      undo: {
        run: async () => {
          const back = await undoDismissDuplicate(input).catch(() => null);
          if (!back?.ok) return false;
          setPairs((ps) => (ps.includes(pair) ? ps : [...ps.slice(0, at), pair, ...ps.slice(at)]));
          return true;
        },
        done: "Back in the list",
      },
    });
  };

  const merged = (done: Merged) => {
    setReviewing(null);
    setPairs((ps) => ps.filter((p) => p.a.id !== done.mergedId && p.b.id !== done.mergedId));
    router.refresh();
  };

  if (!pairs.length) {
    return (
      <EmptyState title="No duplicates to review">
        {object === "client"
          ? "Spector suggests clients that share a name, website, email or phone. Pairs marked as not duplicates stay out of this list."
          : "Spector suggests people who share a name, email or phone. Pairs marked as not duplicates stay out of this list."}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-2 px-4 py-3 md:px-6">
      <p className="text-sm text-muted" aria-live="polite">
        {pairs.length === 1 ? `1 pair of ${noun} may be duplicates.` : `${pairs.length} pairs of ${noun} may be duplicates.`}
        {limited ? " Showing the first 200: merge or dismiss some to see more." : null}
      </p>
      <Table label={object === "client" ? "Clients that may be duplicates" : "People who may be duplicates"}>
        <THead>
          <tr>
            <TH>{object === "client" ? "Client" : "Person"}</TH>
            <TH>Possible duplicate</TH>
            <TH>Why</TH>
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {pairs.map((p) => (
            <tr key={pairKey(p)}>
              <TD>
                <RecordName object={object} id={p.a.id} name={p.a.name} detail={p.a.detail} />
              </TD>
              <TD>
                <RecordName object={object} id={p.b.id} name={p.b.name} detail={p.b.detail} />
              </TD>
              <TD className="text-sm text-ink-2">{reasonsText(p.reasons)}</TD>
              <TD className="text-right">
                <div className="flex justify-end gap-1.5">
                  <Button size="sm" onClick={() => setReviewing(p)} aria-label={`Review ${p.a.name} and ${p.b.name}`}>
                    Review
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void dismiss(p)} aria-label={`${p.a.name} and ${p.b.name} aren't duplicates`}>
                    Not duplicates
                  </Button>
                </div>
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      {reviewing ? (
        <MergeSheet object={object} pair={[reviewing.a.id, reviewing.b.id]} timeZone={timeZone} onClose={() => setReviewing(null)} onMerged={merged} />
      ) : null}
    </div>
  );
}

function RecordName({ object, id, name, detail }: { object: MergeObject; id: string; name: string; detail: string | null }) {
  return (
    <div className="flex min-w-0 flex-col">
      <Link
        href={recordHref({ object, id })}
        className="truncate rounded-sm font-medium text-ink underline-offset-2 hover:text-cta-ink hover:underline"
      >
        {name}
      </Link>
      {detail ? <span className="truncate text-xs text-muted">{detail}</span> : null}
    </div>
  );
}
