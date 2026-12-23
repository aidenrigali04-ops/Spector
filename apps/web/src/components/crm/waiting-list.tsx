"use client";

import Link from "next/link";
import type { WaitingList, WaitingTab } from "@/server/crm/follow-through";
import { ProductLogo } from "../brand/logos";
import { PromiseRow, WaitingCard } from "./follow-through";
import { RecordCount, RecordIndex } from "./record-index";
import { TabLinks } from "./tab-links";

/*
 * The firm's waiting list (M1 Slice 8): what the firm is waiting for on every matter the reader can see,
 * and the promises coming due. Needs attention is only the exceptions: a review date that has passed, or
 * a part waiting for an attorney. Everything else is a quiet row under All open.
 */

const EMPTY: Record<WaitingTab, string> = {
  attention: "Nothing needs attention. A waiting item shows here when its review date passes or a part comes back.",
  mine: "Nothing you own or back up. Add a waiting item from a matter's Overview.",
  open: "Nothing open. Add what the firm is waiting for from a matter's Overview.",
  promises: "No open promises. Add one from a matter's Overview.",
  closed: "Nothing closed yet.",
};

export function WaitingListView({
  tab,
  list,
  review,
  members,
  canReview,
  timeZone,
  now,
}: {
  tab: WaitingTab;
  list: WaitingList;
  review: boolean;
  members: { id: string; name: string }[];
  canReview: boolean;
  timeZone: string;
  now: string;
}) {
  const scope = list.matter ? `&matter=${list.matter.id}` : "";
  const href = (key: WaitingTab) => `/clients/waiting?tab=${key}${scope}`;
  const context = { members, canReview, timeZone, now };
  const count = tab === "promises" ? list.promises.length : list.items.length;
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Waiting on" count={<RecordCount value={count} />}>
      <TabLinks
        label="Waiting on"
        current={tab}
        tabs={[
          { key: "attention", label: "Needs attention", href: href("attention") },
          { key: "mine", label: "Mine", href: href("mine") },
          { key: "open", label: "All open", href: href("open") },
          { key: "promises", label: "Promises", href: href("promises") },
          { key: "closed", label: "Closed", href: href("closed") },
        ]}
      />
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
        {list.matter || review ? (
          <p className="mt-4 text-sm text-muted">
            {list.matter ? (
              <>
                On <Link href={`/matters/${list.matter.id}`} className="font-medium text-cta-ink hover:underline">{list.matter.name}</Link>
              </>
            ) : null}
            {review ? `${list.matter ? ", w" : "W"}ith a part waiting for review` : null}
            {" · "}
            <Link href={`/clients/waiting?tab=${tab}`} className="font-medium text-cta-ink hover:underline">
              Show the whole firm
            </Link>
          </p>
        ) : null}
        {count === 0 ? (
          <p className="mx-auto max-w-sm py-16 text-center text-sm text-muted">{EMPTY[tab]}</p>
        ) : tab === "promises" ? (
          <ul className="mt-4 flex flex-col divide-y divide-line rounded-md border border-line">
            {list.promises.map((p) => (
              <li key={p.id}>
                <PromiseRow promise={p} context={context} updates={[]} readOnly={false} showClient />
              </li>
            ))}
          </ul>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {list.items.map((item) => (
              <li key={item.id}>
                <WaitingCard item={item} context={context} readOnly={false} showMatter />
              </li>
            ))}
          </ul>
        )}
      </div>
    </RecordIndex>
  );
}
