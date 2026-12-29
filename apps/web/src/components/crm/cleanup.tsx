"use client";

import type { Cleanup, CleanupItem } from "@spector/core";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { IssueInput } from "@/app/(paper)/(app)/clients/data-quality-actions";
import { dismissDuplicate, undoDismissDuplicate } from "@/app/(paper)/(app)/clients/merge-actions";
import type { SaveInput, SaveResult } from "@/app/(paper)/(app)/clients/property-actions";
import { useAsking } from "../ai/asking";
import { useShell } from "../shell/shell-context";
import { Button, EmptyState, Spinner, TBody, TD, TH, THead, Table } from "../ui";
import { Actions, OFFLINE, RecordLink, save } from "./data-quality-parts";
import { MergeSheet, type Merged } from "./merge-sheet";
import { recordHref } from "./record-actions";
import { ROLE_LABEL } from "./record-parts";

/*
 * Cleanup in the data quality list (M1, Slice 6): Spector looks through the names, companies and job titles of the
 * clients and people whoever asks can change, and proposes what to fix. A pair opens in the merge sheet, as any
 * duplicates do; a company or a role is saved as an edit, with Undo. What's found is kept while the page is open.
 */

interface Kept {
  items: CleanupItem[];
  looked: string[];
  more: boolean;
}

export interface CleanupState {
  kept: Kept | null;
  asking: boolean;
  stopped: boolean;
  problem: { message: string; final: boolean } | null;
  look: () => void;
  stop: () => void;
  take: (keys: readonly string[]) => void;
  putBack: (item: CleanupItem) => void;
}

const isCleanup = (body: Record<string, unknown>): { found: Cleanup } | null => (Array.isArray(body.items) && Array.isArray(body.looked) ? { found: body as unknown as Cleanup } : null);

/** What was found in this visit's looks, and asking for one. Held by the page, since a tab that's put away forgets. */
export function useCleanup(): CleanupState {
  const { asked, now, send, stop, dismiss } = useAsking<object, { found: Cleanup }>("cleanup", isCleanup);
  const [kept, setKept] = useState<Kept | null>(null);
  // Everything found, in the order found, so what's undone goes back to its place.
  const order = useRef<string[]>([]);
  const leave = useRef(dismiss);
  useEffect(() => {
    leave.current = dismiss;
  });
  // What was asked is of this visit to the page.
  useEffect(() => () => leave.current(), []);

  const look = async () => {
    if (now()?.reply.status === "asking") return;
    await send({}, "/api/crm/cleanup", { looked: kept?.looked ?? [] });
    const reply = now()?.reply;
    if (reply?.status !== "read") return;
    const { items, looked, more } = reply.found;
    dismiss();
    order.current.push(...items.map((i) => i.key));
    setKept((was) => ({ items: [...(was?.items ?? []), ...items], looked: [...(was?.looked ?? []), ...looked], more }));
  };
  const reply = asked?.reply;
  return {
    kept,
    asking: reply?.status === "asking",
    stopped: reply?.status === "stopped",
    problem: reply?.status === "failed" ? { message: reply.message, final: reply.final } : null,
    look: () => void look(),
    stop,
    take: (keys) => setKept((was) => was && { ...was, items: was.items.filter((i) => !keys.includes(i.key)) }),
    putBack: (item) =>
      setKept((was) => {
        if (!was || was.items.some((i) => i.key === item.key)) return was;
        const place = (i: CleanupItem) => order.current.indexOf(i.key);
        return { ...was, items: [...was.items, item].sort((a, b) => place(a) - place(b)) };
      }),
  };
}

/** The people and clients an item is about. */
const idsOf = (item: CleanupItem) => (item.kind === "duplicate" ? [item.a.id, item.b.id] : [item.person.id]);

export function CleanupPanel({
  state,
  timeZone,
  refused,
  dismiss,
  onRole,
}: {
  state: CleanupState;
  timeZone: string;
  /** Says why an edit wasn't saved, as the page's other lists do. */
  refused: (result: SaveResult | null, what: string) => void;
  /** Keeps a suggestion off the list for the firm, with Undo. */
  dismiss: (issue: IssueInput, gone: () => void, back: () => void, done: string) => Promise<void>;
  /** Somebody was given a role here, or it was taken back: the list of people with none follows. */
  onRole: (personId: string, given: boolean) => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [reviewing, setReviewing] = useState<Extract<CleanupItem, { kind: "duplicate" }> | null>(null);
  const { kept, asking, problem, take, putBack } = state;

  const accept = async (item: Exclude<CleanupItem, { kind: "duplicate" }>) => {
    const { name, id } = item.person;
    const role = item.kind === "role";
    const what = role ? `${name}'s roles` : `the company on ${name}`;
    const edit: SaveInput = role ? { object: "person", id, property: "client_roles", expected: [], value: [item.role] } : { object: "person", id, property: "company", expected: item.from, value: item.client.name };
    take([item.key]);
    const result = await save(edit);
    if (!result?.ok) {
      // One that changed since isn't what was read any more.
      if (!(result?.ok === false && result.reason === "changed")) putBack(item);
      return refused(result, what);
    }
    if (role) onRole(id, true);
    notify(role ? `${name} is now ${ROLE_LABEL[item.role]} at ${item.client.name}` : `${name}'s company is now ${item.client.name}`, {
      undo: {
        run: async () => {
          const back = await save({ ...edit, expected: result.value, value: role ? [] : item.from });
          if (!back?.ok) return false;
          if (role) onRole(id, false);
          putBack(item);
          return true;
        },
        done: "Put back",
      },
    });
  };

  const notDuplicates = async (item: Extract<CleanupItem, { kind: "duplicate" }>) => {
    const pair = { object: item.object, a: item.a.id, b: item.b.id };
    take([item.key]);
    const result = await dismissDuplicate(pair).catch(() => ({ ok: false as const, message: OFFLINE }));
    if (!result.ok) {
      putBack(item);
      notify(result.message, { tone: "danger" });
      return;
    }
    notify(`${item.a.name} and ${item.b.name} marked as not duplicates`, {
      undo: {
        run: async () => {
          const back = await undoDismissDuplicate(pair).catch(() => null);
          if (!back?.ok) return false;
          putBack(item);
          return true;
        },
        done: "Back in the list",
      },
    });
  };

  const merged = (done: Merged) => {
    setReviewing(null);
    // What was said of the one that's gone is said of nobody.
    take((kept?.items ?? []).filter((i) => idsOf(i).includes(done.mergedId) || (i.kind !== "duplicate" && i.client.id === done.mergedId)).map((i) => i.key));
    router.refresh();
  };

  const items = kept?.items ?? [];
  const lookLabel = !kept ? "Look for more to fix" : kept.more ? "Look through more" : "Look again";
  const line = asking ? "Spector is looking through the records…" : problem ? problem.message : state.stopped ? "Stopped. Nothing was changed." : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted">
          Spector reads names, companies and job titles, and proposes what may need fixing: the same client or person on file twice, a company written another way, a role a job title points to. Clients who declined AI use are left out.
        </p>
        {asking ? (
          <Button size="sm" onClick={state.stop}>
            Stop
          </Button>
        ) : problem?.final ? null : (
          <Button size="sm" variant={items.length ? "secondary" : "primary"} onClick={state.look}>
            {problem ? "Try again" : lookLabel}
          </Button>
        )}
      </div>
      <p role="status" className={line ? "flex items-center gap-2 text-sm text-ink-2" : "sr-only"}>
        {asking ? <Spinner className="size-3.5 text-muted" /> : null}
        {line ?? (kept ? (items.length === 1 ? "1 proposal." : `${items.length} proposals.`) : "")}
      </p>
      {items.length ? (
        <Table label="Proposed fixes">
          <THead>
            <tr>
              <TH>Record</TH>
              <TH>Proposed</TH>
              <TH className="hidden md:table-cell">Why</TH>
              <TH>
                <span className="sr-only">Actions</span>
              </TH>
            </tr>
          </THead>
          <TBody>
            {items.map((item) => {
              const why = item.kind === "duplicate" ? item.why : item.kind === "company" ? `At ${item.client.name}, whose name is written another way here.` : `Job title: ${item.title}.`;
              return (
                <tr key={item.key}>
                  <TD className="py-2">
                    {item.kind === "duplicate" ? (
                      <div className="flex flex-col gap-1.5">
                        {[item.a, item.b].map((r) => (
                          <RecordLink key={r.id} href={recordHref({ object: item.object, id: r.id })} name={r.name} detail={r.detail ?? (item.object === "client" ? "Client" : "Person")} />
                        ))}
                      </div>
                    ) : (
                      <RecordLink href={recordHref({ object: "person", id: item.person.id })} name={item.person.name} detail={item.person.detail ?? "Person"} />
                    )}
                  </TD>
                  <TD className="py-2 text-sm">
                    {item.kind === "duplicate" ? (
                      <span className="font-medium text-ink">{item.object === "client" ? "May be the same client" : "May be the same person"}</span>
                    ) : item.kind === "company" ? (
                      <span className="flex flex-col">
                        <span className="text-xs text-muted">Company</span>
                        <span className="text-muted line-through">{item.from}</span>
                        <span className="font-medium text-ink">{item.client.name}</span>
                      </span>
                    ) : (
                      <span className="flex flex-col">
                        <span className="text-xs text-muted">Role</span>
                        <span className="font-medium text-ink">{ROLE_LABEL[item.role]}</span>
                      </span>
                    )}
                    {/* On a phone the Why column folds in here. */}
                    <span className="mt-1 block text-muted md:hidden">{why}</span>
                  </TD>
                  <TD className="hidden text-sm text-ink-2 md:table-cell">{why}</TD>
                  <TD className="text-right">
                    <Actions>
                      {item.kind === "duplicate" ? (
                        <>
                          <Button size="sm" onClick={() => setReviewing(item)} aria-label={`Review ${item.a.name} and ${item.b.name}`}>
                            Review
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void notDuplicates(item)} aria-label={`Not duplicates: ${item.a.name} and ${item.b.name}`}>
                            Not duplicates
                          </Button>
                        </>
                      ) : item.kind === "company" ? (
                        <>
                          <Button size="sm" onClick={() => void accept(item)} aria-label={`Accept the company for ${item.person.name}`}>
                            Accept
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Dismiss the company for ${item.person.name}`}
                            onClick={() =>
                              void dismiss(
                                { object: "person", id: item.person.id, issue: "format:company", value: item.from },
                                () => take([item.key]),
                                () => putBack(item),
                                `${item.person.name}'s company stays as it is`,
                              )
                            }
                          >
                            Dismiss
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" onClick={() => void accept(item)} aria-label={`Add role for ${item.person.name}: ${ROLE_LABEL[item.role]}`}>
                            Add role
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`No role needed for ${item.person.name}`}
                            onClick={() =>
                              void dismiss(
                                { object: "person", id: item.person.id, issue: "roles", value: [] },
                                () => {
                                  take([item.key]);
                                  onRole(item.person.id, true);
                                },
                                () => {
                                  putBack(item);
                                  onRole(item.person.id, false);
                                },
                                `${item.person.name} stays off the list with no role`,
                              )
                            }
                          >
                            No role needed
                          </Button>
                        </>
                      )}
                    </Actions>
                  </TD>
                </tr>
              );
            })}
          </TBody>
        </Table>
      ) : kept && !asking && !problem ? (
        <EmptyState title={kept.more ? "Nothing in these records" : "Nothing more to fix"}>
          {kept.more ? "There are more records to look through." : "Spector found nothing else to propose in the clients and people you can change."}
        </EmptyState>
      ) : null}
      {reviewing ? <MergeSheet object={reviewing.object} pair={[reviewing.a.id, reviewing.b.id]} timeZone={timeZone} onClose={() => setReviewing(null)} onMerged={merged} /> : null}
    </>
  );
}
