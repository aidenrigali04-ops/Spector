"use client";

import { yearDate } from "@spector/core";
import { daysText, RETENTION_DAYS, RETENTION_SCOPES, type RetentionScope } from "@spector/core/messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog, Select } from "@/components/ui";
import type { HeldMatter } from "@/server/messages/holds";
import { previewLimit, setLimit } from "@/server/messages/records-actions";
import type { Limit } from "@/server/messages/retention";
import { LegalHoldDialog } from "./legal-hold";
import { useLoad, Wait } from "./use-load";
import { offline } from "./use-messages";

/*
 * Settings, Messages: how long each kind of conversation keeps its messages, and the matters on legal hold. Everyone
 * in the firm can read it; owners and admins change it. A limit deletes for good, so a shorter one asks first, with
 * what it would take, and starts a day later.
 */

const FOREVER = "forever";
const LENGTHS = [{ value: FOREVER, label: "Forever" }, ...RETENTION_DAYS.map((d) => ({ value: String(d), label: daysText(d) }))];
/** "messages in public channels", "direct messages": as the audit log says it. */
const what = (scope: RetentionScope) => {
  const { name } = RETENTION_SCOPES.find((s) => s.scope === scope)!;
  return scope === "direct" ? name.toLowerCase() : `messages in ${name.toLowerCase()}`;
};
const some = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const sentence = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function RecordsSettings({ limits: initial, holds, manage, timeZone, now }: { limits: Limit[]; holds: HeldMatter[]; manage: boolean; timeZone: string; now: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const id = useId();
  const [limits, setLimits] = useState(initial);
  const [asking, setAsking] = useState<{ scope: RetentionScope; days: number } | null>(null);
  const [saving, setSaving] = useState<RetentionScope | null>(null);
  const [hold, setHold] = useState<string | null>(null);
  const day = (iso: string) => yearDate(new Date(iso), new Date(now), timeZone);

  const save = async (scope: RetentionScope, days: number | null): Promise<string | null> => {
    setSaving(scope);
    const r = await setLimit(scope, days).catch(offline("Nothing changed."));
    setSaving(null);
    if (!r.ok) return r.error;
    setLimits(r.data);
    notify(days === null ? `${sentence(what(scope))} are kept forever` : `${sentence(what(scope))} are deleted after ${daysText(days)}`);
    return null;
  };
  /** Keeping them longer takes nothing away, so it's saved at once. Keeping them for less asks first. */
  const choose = async ({ scope, days: was }: Limit, value: string) => {
    const days = value === FOREVER ? null : Number(value);
    if (days === was) return;
    if (days !== null && (was === null || days < was)) return setAsking({ scope, days });
    const error = await save(scope, days);
    if (error) notify(error, { tone: "danger" });
  };

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby={`${id}-kept`}>
        <h2 id={`${id}-kept`} className="text-sm font-semibold text-ink">
          How long messages are kept
        </h2>
        <p className="mt-1 mb-3 max-w-[70ch] text-sm text-muted">
          Forever, unless you set a limit. Once the last message in a thread is older than its limit, the whole thread is deleted for good, with its files. This covers everyone in the firm.
        </p>
        <ul className="divide-y divide-line rounded-lg border border-line bg-card">
          {RETENTION_SCOPES.map(({ scope, name, hint }) => {
            const limit = limits.find((l) => l.scope === scope)!;
            const label = limit.days === null ? "Forever" : daysText(limit.days);
            return (
              <li key={scope} className="flex items-center justify-between gap-6 px-4 py-3.5 max-sm:flex-col max-sm:items-start max-sm:gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{name}</p>
                  <p id={`${id}-${scope}`} className="mt-0.5 text-sm text-muted">
                    {hint}
                    {limit.days !== null && limit.setAt ? ` Set by ${limit.setBy ?? "a former member"} on ${day(limit.setAt)}` : null}
                    {limit.days !== null && limit.startsAt ? (Date.parse(limit.startsAt) > Date.parse(now) ? `, and starts on ${day(limit.startsAt)}.` : ".") : null}
                  </p>
                </div>
                {manage ? (
                  <div className="w-32 shrink-0">
                    <Select
                      aria-label={`How long ${what(scope)} are kept`}
                      aria-describedby={`${id}-${scope}`}
                      value={limit.days === null ? FOREVER : String(limit.days)}
                      // A limit set some other way still has its line in the list.
                      options={limit.days === null || RETENTION_DAYS.includes(limit.days) ? LENGTHS : [...LENGTHS, { value: String(limit.days), label }]}
                      disabled={saving !== null}
                      onValueChange={(value) => void choose(limit, value)}
                    />
                  </div>
                ) : (
                  <p className="shrink-0 text-sm text-ink">{label}</p>
                )}
              </li>
            );
          })}
        </ul>
        {manage ? null : <p className="mt-3 text-xs text-muted">Only owners and admins can change these.</p>}
      </section>

      <section aria-labelledby={`${id}-holds`}>
        <h2 id={`${id}-holds`} className="text-sm font-semibold text-ink">
          Legal holds
        </h2>
        <p className="mt-1 mb-3 max-w-[70ch] text-sm text-muted">
          While a matter is on legal hold, no message or file in its channel can be deleted, by anyone or by a limit, and neither can the matter.{" "}
          {manage ? "Place one from a matter’s Actions menu." : "Owners and admins place them."}
        </p>
        {holds.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line bg-card">
            {holds.map((h) => (
              <li key={h.matterId} className="flex items-start justify-between gap-6 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm">
                    <Link href={`/matters/${h.matterId}`} className="rounded-sm font-medium text-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      {h.matter}
                    </Link>
                    {h.number ? <span className="ml-2 text-muted">{h.number}</span> : null}
                  </p>
                  <p className="mt-0.5 text-sm whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{h.reason}</p>
                  <p className="mt-1 text-xs text-muted">
                    {h.placedBy ?? "Former member"}, {day(h.placedAt)}
                  </p>
                </div>
                {manage ? (
                  <Button size="sm" aria-label={`Manage the legal hold on ${h.matter}`} onClick={() => setHold(h.matterId)}>
                    Manage
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-line bg-card px-4 py-3.5 text-sm text-muted">No matter you can open is on legal hold.</p>
        )}
      </section>

      {asking ? <ShorterDialog {...asking} onClose={() => setAsking(null)} onSet={() => save(asking.scope, asking.days)} /> : null}
      {hold ? <LegalHoldDialog matterId={hold} onClose={() => setHold(null)} onChanged={() => router.refresh()} /> : null}
    </div>
  );
}

const preview = (id: string) => {
  const [scope, days] = id.split(" ");
  return previewLimit(scope as RetentionScope, Number(days));
};

/** Asks before a limit starts to delete: what it would take, and when. */
function ShorterDialog({ scope, days, onClose, onSet }: { scope: RetentionScope; days: number; onClose: () => void; onSet: () => Promise<string | null> }) {
  const { state, again } = useLoad(preview, `${scope} ${days}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = async () => {
    setBusy(true);
    const error = await onSet();
    setBusy(false);
    if (error) setProblem(error);
    else onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`Delete ${what(scope)} after ${daysText(days)}?`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {/* What it would delete is known before it can be chosen. */}
          <Button variant="destructive" loading={busy} disabled={!state?.ok} onClick={() => void set()}>
            Delete after {daysText(days)}
          </Button>
        </>
      }
    >
      {state?.ok ? (
        <div className="flex flex-col gap-3 text-sm text-ink-2">
          <p>
            {state.data.messages ? (
              <>
                <strong className="font-medium text-ink">
                  {some(state.data.messages, "message")} in {some(state.data.conversations, "conversation")}
                </strong>{" "}
                {state.data.messages === 1 ? "is" : "are"} past that now.{" "}
              </>
            ) : (
              "Nothing is past that yet. "
            )}
            Deleting starts a day from now, so you can still change your mind. What’s deleted can’t be brought back, by you or by Spector.
          </p>
          {state.data.held ? <p>{some(state.data.held, "more message")} past it {state.data.held === 1 ? "stays" : "stay"}, on legal hold.</p> : null}
          {scope === "records" ? <p>To keep a copy, export a matter’s messages first, from its Actions menu.</p> : null}
        </div>
      ) : (
        <div className="-mx-5">
          <Wait state={state} again={again} />
        </div>
      )}
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Dialog>
  );
}
