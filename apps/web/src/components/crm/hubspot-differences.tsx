"use client";

import { customKey } from "@spector/core";
import type { IssueInput } from "@/app/(paper)/(app)/clients/data-quality-actions";
import type { HubspotDifference } from "@/server/crm/hubspot-differences";
import { Button, EmptyState, TBody, TD, TH, THead, Table } from "../ui";
import { Actions, RecordLink, type Edits } from "./data-quality-parts";
import { recordHref } from "./record-actions";

/*
 * HubSpot in the data quality list: the details that aren't what HubSpot last gave for the same client or person. Keep up
 * to date never writes over what somebody changed here, so this is where they choose: HubSpot's is saved as an edit, and
 * Spector's stays off the list until either one changes. Both have Undo.
 */

/** A property in the middle of a sentence: the firm's own keeps its capitals. */
const spoken = (d: HubspotDifference) => (customKey(d.property) ? d.label : d.label.toLowerCase());
/** "the phone on Quarry Lane". */
export const differenceText = (d: HubspotDifference, name: string) => `the ${spoken(d)} on ${name}`;

const Value = ({ children }: { children: string | null }) => (children === null ? <span className="text-muted">Empty</span> : <span className="line-clamp-3 break-words whitespace-pre-wrap">{children}</span>);

export function HubspotPanel({
  edits,
  named,
  dismiss,
  more,
}: {
  edits: Edits<HubspotDifference>;
  /** The record as it's called now. */
  named: (d: HubspotDifference) => string;
  /** Keeps a suggestion off the list for the firm, with Undo. */
  dismiss: (issue: IssueInput, gone: () => void, back: () => void, done: string) => Promise<void>;
  /** Says that there are more than are shown. */
  more: React.ReactNode;
}) {
  if (!edits.rows.length) return <EmptyState title="Nothing differs from HubSpot">When a detail is changed here and HubSpot has another, it shows up so you can choose between them.</EmptyState>;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-prose text-sm text-muted">Details that aren&apos;t what HubSpot last gave, usually because someone changed them here. Nothing in HubSpot is changed.</p>
        <Button size="sm" loading={edits.busy} onClick={() => void edits.takeAll()}>
          Use HubSpot&apos;s for all
        </Button>
      </div>
      {more}
      <Table label="Details that differ from HubSpot">
        <THead>
          <tr>
            <TH>Record</TH>
            <TH className="hidden md:table-cell">Property</TH>
            <TH className="hidden md:table-cell">In Spector</TH>
            <TH className="hidden md:table-cell">In HubSpot</TH>
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {edits.rows.map((d) => {
            const name = named(d);
            const what = differenceText(d, name);
            return (
              <tr key={`${d.id}:${d.property}`}>
                <TD className="max-md:w-full max-md:max-w-0 max-md:py-2.5">
                  <RecordLink href={recordHref({ object: d.object, id: d.id })} name={name} detail={d.object === "client" ? "Client" : "Person"} />
                  {/* On a phone the next three columns are here, each value under whose it is. */}
                  <div className="mt-1.5 text-sm md:hidden">
                    <p className="text-xs font-medium text-ink-2">{d.label}</p>
                    <dl className="mt-0.5 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2">
                      <dt className="text-xs text-muted">Spector</dt>
                      <dd className="text-ink">
                        <Value>{d.ours}</Value>
                      </dd>
                      <dt className="text-xs text-muted">HubSpot</dt>
                      <dd className="text-ink">
                        <Value>{d.theirs}</Value>
                      </dd>
                    </dl>
                  </div>
                </TD>
                <TD className="hidden text-sm text-ink-2 md:table-cell">{d.label}</TD>
                <TD className="hidden text-sm text-ink md:table-cell">
                  <Value>{d.ours}</Value>
                </TD>
                <TD className="hidden text-sm text-ink md:table-cell">
                  <Value>{d.theirs}</Value>
                </TD>
                <TD className="text-right">
                  <Actions>
                    <Button size="sm" disabled={edits.busy} onClick={() => void edits.take(d)} aria-label={`Use HubSpot's for ${what}`}>
                      Use HubSpot&apos;s
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={edits.busy}
                      aria-label={`Keep Spector's for ${what}`}
                      onClick={() =>
                        void dismiss(
                          { object: d.object, id: d.id, issue: `hubspot:${d.property}`, value: { ours: d.from, theirs: d.to } },
                          () => edits.remove(d),
                          () => edits.restore(d),
                          `Kept Spector's for ${what}`,
                        )
                      }
                    >
                      Keep Spector&apos;s
                    </Button>
                  </Actions>
                </TD>
              </tr>
            );
          })}
        </TBody>
      </Table>
    </>
  );
}
