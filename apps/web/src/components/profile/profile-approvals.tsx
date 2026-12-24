"use client";

import { AD_NOTE_ABOUT } from "@spector/core";
import { useState, useTransition } from "react";
import { decideCopy, setProfilesNeedApproval } from "@/app/(paper)/(app)/settings/profile/actions";
import { Section } from "@/components/settings/settings-form";
import { Button, Switch, Textarea } from "@/components/ui";
import type { WaitingCopy } from "@/server/member-profiles";
import { placeOf } from "./ad-notes";
import { ProfileCard } from "./profile-card";

/** A waiting copy with when it was sent, worded on the server. */
export type WaitingRow = WaitingCopy & { submitted: string };

/*
 * Settings → Your profile, for owners and admins (S3): whether the firm approves profiles before they're published,
 * and the copies waiting. A reviewer sees exactly what would go live, then approves it or turns it down with a note
 * the lawyer reads on their own profile page.
 */
export function ProfileApprovals({ needsApproval, waiting }: { needsApproval: boolean; waiting: WaitingRow[] }) {
  const [on, setOn] = useState(needsApproval);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // A decided copy leaves `waiting` when the page refreshes; it stays listed, with its outcome, until the page is left.
  const [rows, setRows] = useState(waiting);
  const [lastWaiting, setLastWaiting] = useState(waiting);
  const [decided, setDecided] = useState<Record<string, Outcome>>({});
  if (waiting !== lastWaiting) {
    setLastWaiting(waiting);
    setRows((r) => [...r, ...waiting.filter((w) => !r.some((x) => x.id === w.id))]);
  }
  const listed = rows.filter((r) => decided[r.id] || waiting.some((w) => w.id === r.id));
  const open = listed.filter((r) => !decided[r.id]).length;

  const toggle = (next: boolean) => {
    setOn(next);
    setRuleError(null);
    start(async () => {
      const r = await setProfilesNeedApproval(next);
      if (!r.ok) {
        setOn(!next);
        setRuleError(r.message ?? "Couldn't change the rule. Try again.");
      }
    });
  };

  return (
    <Section title="Profile approvals" description="Only owners and admins see this.">
      <div className="flex flex-col gap-5">
        <label className="flex items-start justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-ink">Approve profiles before they&apos;re published</span>
            <span className="text-xs text-muted">
              {on ? "A lawyer's copy waits here until an owner or admin approves it." : "Lawyers publish their own profiles straight away."}
            </span>
          </span>
          <Switch checked={on} disabled={pending} onCheckedChange={toggle} aria-label="Approve profiles before they're published" />
        </label>
        {ruleError ? (
          <p role="alert" className="text-sm text-danger">
            {ruleError}
          </p>
        ) : null}
        {listed.length > 0 ? (
          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <h3 className="text-sm font-medium text-ink">
              Waiting for you <span className="font-normal text-muted">({open})</span>
            </h3>
            <ul className="flex flex-col gap-3">
              {listed.map((w) => (
                <WaitingItem key={w.id} copy={w} done={decided[w.id] ?? null} onDecided={(o) => setDecided((d) => ({ ...d, [w.id]: o }))} />
              ))}
            </ul>
          </div>
        ) : on ? (
          <p className="border-t border-line pt-5 text-sm text-muted">Nothing is waiting. New copies show up here.</p>
        ) : null}
      </div>
    </Section>
  );
}

type Outcome = "approved" | "turned down";

function WaitingItem({ copy, done, onDecided }: { copy: WaitingRow; done: Outcome | null; onDecided: (o: Outcome) => void }) {
  const [open, setOpen] = useState(false);
  const [turningDown, setTurningDown] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const decide = (approve: boolean) =>
    start(async () => {
      setError(null);
      const r = await decideCopy({ id: copy.id, approve, note: approve ? undefined : note });
      if (r.ok) onDecided(approve ? "approved" : "turned down");
      else setError(r.message ?? "Couldn't save the decision. Try again.");
    });

  if (done) {
    return (
      <li role="status" className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-muted">
        {copy.name || "Their profile"}: {done === "approved" ? "approved and live." : "turned down. They'll see your note on their profile page."}
      </li>
    );
  }

  return (
    <li className="rounded-lg border border-line bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{copy.name || "Unnamed"}</p>
          <p className="text-xs text-muted">
            {copy.visibility === "public" ? "Public" : "Link only"}, sent {/^(Just now|Yesterday)$/.test(copy.submitted) ? copy.submitted.toLowerCase() : copy.submitted}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide copy" : "Read copy"}
        </Button>
      </div>
      {open ? (
        <div className="flex flex-col gap-4 border-t border-line px-4 py-4">
          <ProfileCard data={copy.content} className="max-w-[420px]" />
          {copy.kept.length > 0 ? (
            <div className="flex flex-col gap-2">
              <h4 className="text-sm font-medium text-ink">Look at these against your state&apos;s advertising rules</h4>
              <p className="text-sm text-muted">Spector pointed them out, and {copy.name.split(" ")[0] || "they"} kept them.</p>
              <ul className="flex flex-col gap-2 border-l-2 border-warn-mark py-0.5 pl-3 text-sm text-ink-2">
                {copy.kept.map((n, i) => (
                  <li key={i}>
                    {n.words ? <span className="font-medium text-ink">“{n.words}” </span> : null}
                    {AD_NOTE_ABOUT[n.id]}
                    {n.words ? <span className="text-muted"> ({placeOf(n).replace(/^your /, "")})</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {turningDown ? (
            <div className="flex flex-col gap-2">
              <label htmlFor={`note-${copy.id}`} className="text-sm font-medium text-ink">
                Tell them what to change <span className="font-normal text-muted">(optional)</span>
              </label>
              <Textarea id={`note-${copy.id}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Take out the line about guaranteed results." />
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {turningDown ? (
              <>
                <Button type="button" variant="primary" disabled={pending} onClick={() => decide(false)}>
                  Turn down
                </Button>
                <Button type="button" variant="ghost" disabled={pending} onClick={() => setTurningDown(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="primary" disabled={pending} onClick={() => decide(true)}>
                  Approve and publish
                </Button>
                <Button type="button" variant="secondary" disabled={pending} onClick={() => setTurningDown(true)}>
                  Turn down
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}
