"use client";

import { aboutKeys, CUSTOM_PROPERTY_TYPES, type CustomPropertyType } from "@spector/core";
import { ArrowDown, ArrowUp, Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, EmptyState, IconButton, Tabs } from "@/components/ui";
import type { PropertyDefinition } from "@/server/crm/custom-properties";
import type { RecordObject } from "@/server/crm/filters";
import type { RecordLayout } from "@/server/crm/layouts";
import { SettingsHeader } from "../settings-ui";
import { resetLayout, saveLayout, type LayoutResult } from "./actions";

/*
 * Settings, Record layouts, as HubSpot's record customization: for each kind of record, which of the firm's own
 * properties the About card shows and in what order. Spector's own properties come first on every record, and
 * every property, on the card or not, is in All properties.
 */

const KINDS: { value: RecordObject; label: string; noun: string }[] = [
  { value: "client", label: "Clients", noun: "client" },
  { value: "person", label: "People", noun: "people" },
  { value: "matter", label: "Matters", noun: "matter" },
];
const TYPE_LABEL = Object.fromEntries(CUSTOM_PROPERTY_TYPES.map((t) => [t.value, t.label])) as Record<CustomPropertyType, string>;

async function settle(action: () => Promise<LayoutResult>): Promise<LayoutResult> {
  try {
    return await action();
  } catch {
    return { ok: false, reason: "failed", message: "Couldn't reach Spector. Try again." };
  }
}

export function LayoutSettings({
  properties,
  layouts,
  canManage,
}: {
  properties: Record<RecordObject, PropertyDefinition[]>;
  layouts: Record<RecordObject, RecordLayout | null>;
  canManage: boolean;
}) {
  const [object, setObject] = useState<RecordObject>("client");
  return (
    <>
      <SettingsHeader title="Record layouts">
        Which of the firm&apos;s own properties a record&apos;s About card shows, and in what order. Spector&apos;s own come first, and every property is one
        click away in All properties.
        {canManage ? null : " Owners and admins change them."}
      </SettingsHeader>
      <Tabs value={object} onValueChange={setObject} tabs={KINDS.map(({ value, label }) => ({ value, label }))} aria-label="Kind of record" />
      <div className="mt-4">
        {/* Each kind keeps its own draft; one opened again starts from what's saved. */}
        <KindLayout key={object} object={object} properties={properties[object]} layout={layouts[object]} canManage={canManage} />
      </div>
    </>
  );
}

function KindLayout({
  object,
  properties,
  layout,
  canManage,
}: {
  object: RecordObject;
  properties: PropertyDefinition[];
  layout: RecordLayout | null;
  canManage: boolean;
}) {
  const { notify } = useShell();
  // What this page just saved, shown until the page is read again with it (or with someone's since).
  const [after, setAfter] = useState<{ layout: RecordLayout | null } | null>(null);
  const [given, setGiven] = useState(layout?.updatedAt ?? null);
  if (given !== (layout?.updatedAt ?? null)) {
    setGiven(layout?.updatedAt ?? null);
    setAfter(null);
  }
  const current = after ? after.layout : layout;
  const live = properties.filter((p) => !p.archived);
  const saved = aboutKeys(live, current?.properties ?? null);
  // The draft starts from what's saved; changed, it's the person's until saved or discarded.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  const chosen = draft ?? saved;
  const dirty = draft !== null && draft.join() !== saved.join();
  const byKey = new Map(live.map((p) => [p.key, p]));
  const on = chosen.flatMap((k) => byKey.get(k) ?? []);
  const off = live.filter((p) => !chosen.includes(p.key));
  const noun = KINDS.find((k) => k.value === object)!.noun;
  const layoutName = `${noun} layout`;

  if (!live.length) {
    return (
      <div className="rounded-lg border border-line bg-card">
        <EmptyState
          title={`No ${noun} properties yet`}
          action={
            canManage ? (
              <Button asChild>
                <Link href="/settings/properties">Create one in Properties</Link>
              </Button>
            ) : undefined
          }
        >
          The firm&apos;s own properties are laid out here once someone creates them.
        </EmptyState>
      </div>
    );
  }

  const change = (next: string[]) => {
    setFailed(null);
    setDraft(next);
  };
  const move = (key: string, by: -1 | 1) => {
    const next = [...chosen];
    const at = next.indexOf(key);
    [next[at], next[at + by]] = [next[at + by]!, next[at]!];
    change(next);
  };

  const run = async (kind: "save" | "reset", action: () => Promise<LayoutResult>, done: string) => {
    setBusy(kind);
    setFailed(null);
    const result = await settle(action);
    setBusy(null);
    if (!result.ok) return setFailed(result.message);
    setAfter({ layout: result.layout });
    setDraft(null);
    notify(done);
  };

  const row = (p: PropertyDefinition) => (
    <span className="flex min-w-0 flex-1 flex-col leading-tight">
      <span data-name className="truncate text-sm font-medium text-ink">
        {p.label}
      </span>
      <span className="truncate text-xs text-muted">
        {TYPE_LABEL[p.type]}, in {p.group}
      </span>
    </span>
  );

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby={`${object}-on`} className="rounded-lg border border-line bg-card">
          <h2 id={`${object}-on`} className="border-b border-line px-4 py-2.5 text-sm font-semibold text-ink">
            On the About card <span className="font-normal text-muted tabular-nums">{on.length}</span>
          </h2>
          {on.length ? (
            <ol aria-label="On the About card" className="divide-y divide-line">
              {on.map((p, i) => (
                <li key={p.key} className="flex items-center gap-2 px-4 py-2">
                  <span aria-hidden className="w-5 shrink-0 text-xs text-muted tabular-nums">
                    {i + 1}
                  </span>
                  {row(p)}
                  {canManage ? (
                    <span className="flex shrink-0 gap-0.5">
                      <IconButton size="sm" label={`Move ${p.label} up`} disabled={i === 0} onClick={() => move(p.key, -1)}>
                        <ArrowUp aria-hidden className="size-3.5" />
                      </IconButton>
                      <IconButton size="sm" label={`Move ${p.label} down`} disabled={i === on.length - 1} onClick={() => move(p.key, 1)}>
                        <ArrowDown aria-hidden className="size-3.5" />
                      </IconButton>
                      <IconButton size="sm" label={`Take ${p.label} off the About card`} onClick={() => change(chosen.filter((k) => k !== p.key))}>
                        <Minus aria-hidden className="size-3.5" />
                      </IconButton>
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-4 py-6 text-sm text-muted">The About card shows none of the firm&apos;s own properties. They&apos;re all in All properties.</p>
          )}
        </section>

        <section aria-labelledby={`${object}-off`} className="rounded-lg border border-line bg-card">
          <h2 id={`${object}-off`} className="border-b border-line px-4 py-2.5 text-sm font-semibold text-ink">
            Not on the About card <span className="font-normal text-muted tabular-nums">{off.length}</span>
          </h2>
          <ul aria-label="Not on the About card" className="divide-y divide-line">
            {off.map((p) => (
              <li key={p.key} className="flex items-center gap-2 px-4 py-2">
                {row(p)}
                {canManage ? (
                  <IconButton size="sm" label={`Put ${p.label} on the About card`} onClick={() => change([...chosen, p.key])}>
                    <Plus aria-hidden className="size-3.5" />
                  </IconButton>
                ) : null}
              </li>
            ))}
          </ul>
          {off.length ? null : <p className="px-4 py-6 text-sm text-muted">Every property is on the card.</p>}
        </section>
      </div>

      {failed ? (
        <Callout tone="danger" className="mt-4">
          {failed}
        </Callout>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {current ? `Saved by ${current.updatedBy ?? "a former member"}.` : "The default: every property, in its group's order."}
        </p>
        {canManage ? (
          <div className="flex items-center gap-2">
            {current ? (
              <Button
                variant="ghost"
                loading={busy === "reset"}
                disabled={busy !== null}
                onClick={() => void run("reset", () => resetLayout({ object, seen: current.updatedAt }), `Put back the default ${layoutName}`)}
              >
                Use the default
              </Button>
            ) : null}
            {dirty ? (
              <Button
                variant="ghost"
                disabled={busy !== null}
                onClick={() => {
                  setDraft(null);
                  setFailed(null);
                }}
              >
                Discard changes
              </Button>
            ) : null}
            <Button
              variant="primary"
              loading={busy === "save"}
              disabled={!dirty || busy !== null}
              onClick={() => void run("save", () => saveLayout({ object, properties: chosen, seen: current?.updatedAt ?? null }), `Saved the ${layoutName}`)}
            >
              Save layout
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
