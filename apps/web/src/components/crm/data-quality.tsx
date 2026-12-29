"use client";

import { QUIET_LEAD_DAYS, yearDate, type FormatRule } from "@spector/core";
import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { dismissIssue, undoDismissIssue, type IssueInput } from "@/app/(paper)/(app)/clients/data-quality-actions";
import type { SaveInput, SaveResult } from "@/app/(paper)/(app)/clients/property-actions";
import type { ContactRole } from "@/server/crm/client-record";
import type { DataQuality, FormatRow, QualityObject, RoleRow, StaleRow } from "@/server/crm/data-quality";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, EmptyState, floating, menuItem, Skeleton, TabPanel, Tabs, TBody, TD, TH, THead, Table } from "../ui";
import { CleanupPanel, useCleanup } from "./cleanup";
import { Actions, OFFLINE, RecordLink, save } from "./data-quality-parts";
import { useClientListHref } from "./list-memory";
import { PROPERTIES } from "./properties";
import { recordHref } from "./record-actions";
import { ROLE_LABEL } from "./record-parts";

/*
 * The data quality list (Task 33c), as HubSpot's data quality tools: formatting fixes, people at a client with
 * no role, and clients gone quiet. Each row is a suggestion: Accept saves it as an edit (refused if the record
 * changed since the list was read), Dismiss keeps it off the list for the firm while the value stays the same.
 * Both have Undo. Cleanup, where it's on, is what Spector proposes when asked to look (cleanup.tsx).
 */

type Tab = "formatting" | "roles" | "stale" | "cleanup";

const RULE: Record<FormatRule, string> = { spacing: "spacing", capitals: "capitals", email_case: "email case", phone_format: "phone format" };
const ROLES = Object.keys(ROLE_LABEL) as ContactRole[];

/** "Spacing and capitals". */
export function rulesText(rules: readonly FormatRule[]): string {
  const words = rules.map((r) => RULE[r]);
  const text = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const label = (f: FormatRow) => PROPERTIES[f.object].find((p) => p.key === f.property)?.label ?? f.property;
const fixKey = (f: FormatRow) => `${f.object}:${f.id}:${f.property}`;

/** "Clients / Data quality": back to the list as it was left. */
export function DataQualityCrumbs() {
  const listHref = useClientListHref();
  const crumb = "flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink";
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href={listHref} className={crumb}>
          <ProductLogo product="clients" size={16} />
          Clients
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        Data quality
      </li>
    </TopBarCrumbs>
  );
}

export function DataQualitySkeleton() {
  return (
    <div className="flex flex-col gap-2 px-4 py-4 md:px-6" aria-label="Loading the data quality list">
      <Skeleton className="h-9 w-72" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

/**
 * A record's name once a fix to one of its name properties writes `value` over `was`: a client's name is the fix
 * itself; a person's name starts with the first name and ends with the last, as the reader joins them.
 */
function renamed(f: FormatRow, name: string, was: string, value: string): string {
  if (f.object === "client") return f.property === "name" ? value : name;
  if (f.property === "first_name" && name.startsWith(was)) return value + name.slice(was.length);
  if (f.property === "last_name" && name.endsWith(was)) return name.slice(0, name.length - was.length) + value;
  return name;
}

/** Puts a row back where it was in the list as read. */
function putBack<T>(list: T[], row: T, order: (row: T) => number): T[] {
  return list.includes(row) ? list : [...list, row].sort((a, b) => order(a) - order(b));
}

export function DataQualityList({ data, now, timeZone, looks = false }: { data: DataQuality; now: string; timeZone: string; /** Whether Spector can look for more (`clients-cleanup`). */ looks?: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [seen, setSeen] = useState(data);
  const [formatting, setFormatting] = useState(data.formatting);
  const [roles, setRoles] = useState(data.roles);
  const [stale, setStale] = useState(data.stale);
  const [tab, setTab] = useState<Tab>("formatting");
  const cleanup = useCleanup();
  const [busy, setBusy] = useState(false);
  // Names fixed since the list was read, by "object:id", so every row shows the record as it's now called.
  const [names, setNames] = useState<Record<string, string>>({});
  // A fresh read of the list is the truth.
  if (data !== seen) {
    setSeen(data);
    setNames({});
    setFormatting(data.formatting);
    setRoles(data.roles);
    setStale(data.stale);
  }
  const fixOrder = (f: FormatRow) => data.formatting.findIndex((x) => fixKey(x) === fixKey(f));
  const roleOrder = (r: RoleRow) => data.roles.findIndex((x) => x.id === r.id);
  const staleOrder = (s: StaleRow) => data.stale.findIndex((x) => x.id === s.id);
  const named = (object: QualityObject, id: string, name: string) => names[`${object}:${id}`] ?? name;
  /** Renames the record a fix belongs to, when the fix is to its name: `was` and `value` swap places on Undo. */
  const rename = (f: FormatRow, was: string, value: string) =>
    setNames((all) => {
      const at = `${f.object}:${f.id}`;
      const name = renamed(f, all[at] ?? f.name, was, value);
      return name === (all[at] ?? f.name) ? all : { ...all, [at]: name };
    });

  /** A refused save, said plainly; one that changed since the list was read sends the page to read it again. */
  const refused = (result: SaveResult | null, what: string) => {
    if (!result) return notify(OFFLINE, { tone: "danger" });
    if (result.ok) return;
    if (result.reason === "changed") {
      notify(`${result.by ?? "Someone"} changed ${what} since this list was read.`, { tone: "danger" });
      router.refresh();
      return;
    }
    notify(result.message, { tone: "danger" });
  };

  const dismiss = async (issue: IssueInput, gone: () => void, back: () => void, done: string) => {
    gone();
    const result = await dismissIssue(issue).catch(() => ({ ok: false as const, message: OFFLINE }));
    if (!result.ok) {
      back();
      notify(result.message, { tone: "danger" });
      return;
    }
    notify(done, {
      undo: {
        run: async () => {
          const undone = await undoDismissIssue(issue).catch(() => null);
          if (!undone?.ok) return false;
          back();
          return true;
        },
        done: "Back in the list",
      },
    });
  };

  const accept = async (f: FormatRow) => {
    const what = `the ${label(f).toLowerCase()} on ${named(f.object, f.id, f.name)}`;
    setFormatting((list) => list.filter((x) => x !== f));
    const result = await save({ object: f.object, id: f.id, property: f.property, expected: f.from, value: f.to });
    if (!result?.ok) {
      if (result?.ok === false && result.reason === "changed") return refused(result, what);
      setFormatting((list) => putBack(list, f, fixOrder));
      return refused(result, what);
    }
    rename(f, f.from, f.to);
    notify(`Fixed ${what}`, {
      undo: {
        run: async () => {
          const back = await save({ object: f.object, id: f.id, property: f.property, expected: result.value, value: f.from });
          if (!back?.ok) return false;
          rename(f, f.to, f.from);
          setFormatting((list) => putBack(list, f, fixOrder));
          return true;
        },
        done: "Put back",
      },
    });
  };

  const acceptAll = async () => {
    if (busy) return;
    setBusy(true);
    const fixed: { f: FormatRow; value: unknown }[] = [];
    let changed = 0;
    for (const f of formatting) {
      const result = await save({ object: f.object, id: f.id, property: f.property, expected: f.from, value: f.to });
      if (result?.ok) fixed.push({ f, value: result.value });
      else if (result?.ok === false && result.reason === "changed") changed += 1;
    }
    setBusy(false);
    const done = new Set(fixed.map(({ f }) => f));
    setFormatting((list) => list.filter((f) => !done.has(f)));
    for (const { f } of fixed) rename(f, f.from, f.to);
    if (changed) router.refresh();
    if (!fixed.length) return notify(changed ? "These values changed since this list was read. The list has been read again." : OFFLINE, { tone: "danger" });
    const counted = `Fixed ${fixed.length} ${fixed.length === 1 ? "value" : "values"}`;
    notify(changed ? `${counted}. ${changed} changed since this list was read and ${changed === 1 ? "was" : "were"} left as ${changed === 1 ? "it was" : "they were"}.` : counted, {
      undo: {
        run: async () => {
          let all = true;
          for (const { f, value } of fixed) {
            const back = await save({ object: f.object, id: f.id, property: f.property, expected: value as SaveInput["expected"], value: f.from });
            if (back?.ok) {
              rename(f, f.to, f.from);
              setFormatting((list) => putBack(list, f, fixOrder));
            } else all = false;
          }
          return all;
        },
        done: "Put back",
      },
    });
  };

  const addRole = async (r: RoleRow, role: ContactRole) => {
    const name = named("person", r.id, r.name);
    setRoles((list) => list.filter((x) => x !== r));
    const result = await save({ object: "person", id: r.id, property: "client_roles", expected: [], value: [role] });
    if (!result?.ok) {
      if (!(result?.ok === false && result.reason === "changed")) setRoles((list) => putBack(list, r, roleOrder));
      return refused(result, `${name}'s roles`);
    }
    notify(`${name} is now ${ROLE_LABEL[role]} at ${named("client", r.client.id, r.client.name)}`, {
      undo: {
        run: async () => {
          const back = await save({ object: "person", id: r.id, property: "client_roles", expected: result.value, value: [] });
          if (!back?.ok) return false;
          setRoles((list) => putBack(list, r, roleOrder));
          return true;
        },
        done: "Put back",
      },
    });
  };

  const markFormer = async (s: StaleRow) => {
    const name = named("client", s.id, s.name);
    setStale((list) => list.filter((x) => x !== s));
    const result = await save({ object: "client", id: s.id, property: "status", expected: s.status, value: "former" });
    if (!result?.ok) {
      if (!(result?.ok === false && result.reason === "changed")) setStale((list) => putBack(list, s, staleOrder));
      return refused(result, `${name}'s status`);
    }
    notify(`${name} marked as Former`, {
      undo: {
        run: async () => {
          const back = await save({ object: "client", id: s.id, property: "status", expected: "former", value: s.status });
          if (!back?.ok) return false;
          setStale((list) => putBack(list, s, staleOrder));
          return true;
        },
        done: "Put back",
      },
    });
  };

  const today = new Date(now);
  const day = (at: string) => yearDate(new Date(at), today, timeZone);
  const more = (limited: boolean) => (limited ? <p className="text-sm text-muted">Showing the first 500. Fix or dismiss some to see more.</p> : null);

  return (
    <Tabs
      value={tab}
      onValueChange={setTab}
      aria-label="Data quality"
      className="px-4 py-3 md:px-6"
      tabs={[
        { value: "formatting", label: "Formatting", count: formatting.length },
        {
          value: "roles",
          // Short on a phone, so four stand side by side.
          label: (
            <span>
              <span className="max-sm:hidden">Missing </span>
              <span className="max-sm:inline-block max-sm:first-letter:uppercase">roles</span>
            </span>
          ),
          count: roles.length,
        },
        {
          value: "stale",
          label: (
            <span>
              Stale<span className="max-sm:hidden"> records</span>
            </span>
          ),
          count: stale.length,
        },
        ...(looks ? [{ value: "cleanup" as const, label: "Cleanup", count: cleanup.kept?.items.length }] : []),
      ]}
    >
      <TabPanel value="formatting" className="flex flex-col gap-2 pt-3">
        {formatting.length ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted">Names, emails and phone numbers written in a way the firm&apos;s records don&apos;t usually write them.</p>
              <Button size="sm" variant="primary" loading={busy} onClick={() => void acceptAll()}>
                Accept all
              </Button>
            </div>
            {more(data.limited.formatting)}
            <Table label="Formatting fixes">
              <THead>
                <tr>
                  <TH>Record</TH>
                  <TH className="hidden md:table-cell">Property</TH>
                  <TH className="hidden md:table-cell">Now</TH>
                  <TH>Suggested</TH>
                  <TH className="hidden md:table-cell">Why</TH>
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {formatting.map((f) => {
                  const name = named(f.object, f.id, f.name);
                  return (
                    <tr key={fixKey(f)}>
                      <TD>
                        <RecordLink href={recordHref({ object: f.object, id: f.id })} name={name} detail={f.object === "client" ? "Client" : "Person"} />
                      </TD>
                      <TD className="hidden text-sm text-ink-2 md:table-cell">{label(f)}</TD>
                      <TD className="hidden text-sm whitespace-pre-wrap text-muted md:table-cell">{f.from}</TD>
                      <TD className="text-sm">
                        {/* On a phone the Property and Now columns fold in here. */}
                        <span className="flex flex-col md:hidden">
                          <span className="text-xs text-muted">{label(f)}</span>
                          <span className="whitespace-pre-wrap text-muted line-through">{f.from}</span>
                        </span>
                        <span className="font-medium text-ink">{f.to}</span>
                      </TD>
                      <TD className="hidden text-sm text-ink-2 md:table-cell">{rulesText(f.rules)}</TD>
                      <TD className="text-right">
                        <Actions>
                          <Button size="sm" onClick={() => void accept(f)} aria-label={`Accept the ${label(f)} fix for ${name}`}>
                            Accept
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Dismiss the ${label(f)} fix for ${name}`}
                            onClick={() =>
                              void dismiss(
                                { object: f.object, id: f.id, issue: `format:${f.property}`, value: f.from },
                                () => setFormatting((list) => list.filter((x) => x !== f)),
                                () => setFormatting((list) => putBack(list, f, fixOrder)),
                                `Dismissed the ${label(f).toLowerCase()} fix for ${name}`,
                              )
                            }
                          >
                            Dismiss
                          </Button>
                        </Actions>
                      </TD>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
          </>
        ) : (
          <EmptyState title="Nothing to fix">Names, emails and phone numbers are written the same way across the firm&apos;s clients and people.</EmptyState>
        )}
      </TabPanel>

      <TabPanel value="roles" className="flex flex-col gap-2 pt-3">
        {roles.length ? (
          <>
            <p className="text-sm text-muted">People at a client with no role there. A role says who to call, who approves and who pays.</p>
            {more(data.limited.roles)}
            <Table label="People with no role">
              <THead>
                <tr>
                  <TH>Person</TH>
                  <TH>Client</TH>
                  <TH className="hidden md:table-cell">Job title</TH>
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {roles.map((r) => {
                  const name = named("person", r.id, r.name);
                  return (
                    <tr key={r.id}>
                      <TD>
                        <RecordLink href={recordHref({ object: "person", id: r.id })} name={name} />
                      </TD>
                      <TD>
                        <RecordLink href={recordHref({ object: "client", id: r.client.id })} name={named("client", r.client.id, r.client.name)} />
                      </TD>
                      <TD className="hidden text-sm text-ink-2 md:table-cell">{r.title ?? "—"}</TD>
                      <TD className="text-right">
                        <Actions>
                          <DropdownMenu.Root>
                            <DropdownMenu.Trigger asChild>
                              <Button size="sm" className="gap-1 data-[state=open]:bg-surface" aria-label={`Add role for ${name}`}>
                                Add role
                                <ChevronDown aria-hidden className="size-3.5" />
                              </Button>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Portal>
                              <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className={clsx(floating, "min-w-40")}>
                                {ROLES.map((role) => (
                                  <DropdownMenu.Item key={role} className={menuItem} onSelect={() => void addRole(r, role)}>
                                    {ROLE_LABEL[role]}
                                  </DropdownMenu.Item>
                                ))}
                              </DropdownMenu.Content>
                            </DropdownMenu.Portal>
                          </DropdownMenu.Root>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`${name} needs no role`}
                            onClick={() =>
                              void dismiss(
                                { object: "person", id: r.id, issue: "roles", value: [] },
                                () => setRoles((list) => list.filter((x) => x !== r)),
                                () => setRoles((list) => putBack(list, r, roleOrder)),
                                `${name} stays off the list with no role`,
                              )
                            }
                          >
                            No role needed
                          </Button>
                        </Actions>
                      </TD>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
          </>
        ) : (
          <EmptyState title="Everyone at a client has a role">A person added to a client with no role shows up here.</EmptyState>
        )}
      </TabPanel>

      <TabPanel value="stale" className="flex flex-col gap-2 pt-3">
        {stale.length ? (
          <>
            <p className="text-sm text-muted">Clients gone quiet, the longest first. Mark one as Former, or dismiss it while it stays quiet.</p>
            {more(data.limited.stale)}
            <Table label="Quiet clients">
              <THead>
                <tr>
                  <TH>Client</TH>
                  <TH className="hidden md:table-cell">Status</TH>
                  <TH>Last activity</TH>
                  <TH className="hidden md:table-cell">Why</TH>
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {stale.map((s) => {
                  const name = named("client", s.id, s.name);
                  return (
                    <tr key={s.id}>
                      <TD>
                        <RecordLink href={recordHref({ object: "client", id: s.id })} name={name} />
                      </TD>
                      <TD className="hidden text-sm text-ink-2 md:table-cell">{s.status === "lead" ? "Lead" : "Client"}</TD>
                      <TD className="text-sm text-ink-2">{s.lastActivityAt ? day(s.lastActivityAt) : `Never, added ${day(s.createdAt)}`}</TD>
                      <TD className="hidden text-sm text-ink-2 md:table-cell">{s.reason === "lead" ? `Lead with no activity in ${QUIET_LEAD_DAYS} days` : "No open matter and no activity in a year"}</TD>
                      <TD className="text-right">
                        <Actions>
                          <Button size="sm" onClick={() => void markFormer(s)} aria-label={`Mark ${name} as Former`}>
                            Mark as Former
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Dismiss ${name}`}
                            onClick={() =>
                              void dismiss(
                                { object: "client", id: s.id, issue: "stale", value: s.since },
                                () => setStale((list) => list.filter((x) => x !== s)),
                                () => setStale((list) => putBack(list, s, staleOrder)),
                                `${name} stays off the list while it's quiet`,
                              )
                            }
                          >
                            Dismiss
                          </Button>
                        </Actions>
                      </TD>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
          </>
        ) : (
          <EmptyState title="No quiet clients">
            {`A lead with no activity in ${QUIET_LEAD_DAYS} days, or a client with no open matter and no activity in a year, shows up here.`}
          </EmptyState>
        )}
      </TabPanel>

      {looks ? (
        <TabPanel value="cleanup" className="flex flex-col gap-2 pt-3">
          <CleanupPanel
            state={cleanup}
            timeZone={timeZone}
            refused={refused}
            dismiss={dismiss}
            onRole={(id, given) => {
              const r = data.roles.find((x) => x.id === id);
              if (r) setRoles((list) => (given ? list.filter((x) => x !== r) : putBack(list, r, roleOrder)));
            }}
          />
        </TabPanel>
      ) : null}
    </Tabs>
  );
}
