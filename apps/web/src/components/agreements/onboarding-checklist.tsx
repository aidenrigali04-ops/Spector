"use client";

import { CircleCheck, Circle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { confirmOnboardingStaff, openOnboardedMatter } from "@/app/(paper)/(app)/agreements/onboarding-actions";
import type { MatterOnboarding, MatterOnboardings, OnboardingResult, OnboardingStep } from "@/server/agreements/onboarding";
import { Section } from "../crm/record-frame";
import { useShell } from "../shell/shell-context";
import { Button } from "../ui";

/*
 * What's left once an engagement is signed, on its matter's record: conflicts, each person on the matter, the firm's
 * checklist, then opening the matter. The intake owner (or an owner or admin) confirms each person and the opening
 * separately; the database refuses to open a matter whose conflicts aren't cleared. It goes once nothing is left.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";
/** Coming back to the section reads it again, at most this often: conflicts are cleared elsewhere on the record. */
const REREAD_MS = 3_000;

const linkClass = "rounded-sm text-cta-ink underline-offset-[3px] hover:underline";

/** What still stands between the matter and opening, in words; null when nothing does. */
export function leftBeforeOpening(o: MatterOnboarding): string | null {
  const staff = o.steps.filter((s) => s.kind === "staff" && !s.done).length;
  const parts = [
    o.conflictsOnHold ? "the conflicts reviewer decides" : o.conflictsCleared ? null : "conflicts are cleared",
    staff ? `${staff === 1 ? "one person is" : `${staff} people are`} confirmed` : null,
  ].filter(Boolean);
  return parts.length ? `${o.opens ? "Opens" : "Ready"} once ${parts.join(" and ")}.` : null;
}

export function OnboardingChecklist({ data, onReread }: { data: MatterOnboardings; onReread: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, setBusy] = useState<string | null>(null);
  const readAt = useRef(0);
  const shown = data.onboardings.filter((o) => o.status === "open" || o.steps.some((s) => s.kind === "task" && !s.done));
  if (!shown.length && !data.followUps.length) return null;

  const again = (at: number) => {
    if (busy || at - readAt.current < REREAD_MS) return;
    readAt.current = at;
    onReread();
  };

  const run = async (id: string, act: () => Promise<OnboardingResult>, done: string) => {
    if (busy) return;
    setBusy(id);
    const r = await act().catch((): OnboardingResult => ({ ok: false, message: OFFLINE }));
    setBusy(null);
    notify(r.ok ? done : r.message, r.ok ? undefined : { tone: "danger" });
    // Refused or not, what's shown may be out of date.
    onReread();
    if (r.ok) router.refresh();
  };

  return (
    <Section title="After signing">
      <div onPointerEnter={(e) => again(e.timeStamp)} onFocus={(e) => again(e.timeStamp)} className="flex flex-col gap-4">
        {shown.map((o) => {
          const left = leftBeforeOpening(o);
          return (
            <div key={o.id}>
              <p className="text-xs text-muted">
                <Link href={`/agreements/${o.agreement.id}`} className={linkClass}>
                  {o.agreement.title}
                </Link>{" "}
                is signed.
              </p>
              <ul aria-label={`Steps after ${o.agreement.title}`} className="mt-1.5 flex flex-col">
                {o.steps
                  .filter((s) => s.kind !== "stage")
                  .map((s) => (
                    <Step
                      key={s.id}
                      step={s}
                      note={stepNote(s, o)}
                      confirm={
                        s.kind === "staff" && !s.done && o.canConfirm
                          ? {
                              busy: busy === s.id,
                              onConfirm: () => run(s.id, () => confirmOnboardingStaff(s.id), `${s.person ?? "Their place"} is confirmed`),
                            }
                          : null
                      }
                    />
                  ))}
              </ul>
              {o.status === "active" ? null : o.canConfirm ? (
                <div className="mt-2 flex flex-col items-start gap-1.5">
                  <Button
                    variant={left ? "secondary" : "primary"}
                    size="sm"
                    loading={busy === o.id}
                    onClick={() => run(o.id, () => openOnboardedMatter(o.id), o.opens ? "Matter opened" : "Confirmed")}
                  >
                    {o.opens ? "Open the matter" : "Confirm the checklist"}
                  </Button>
                  {left ? <p className="text-xs text-muted">{left}</p> : null}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">{o.intakeOwner} confirms these{o.opens ? " and opens the matter" : ""}.</p>
              )}
            </div>
          );
        })}
        {data.followUps.map((f) => (
          <p key={f.id} className="text-sm text-ink">
            <Link href={`/agreements/${f.agreement.id}`} className={linkClass}>
              {f.agreement.title}
            </Link>{" "}
            {f.outcome === "expired" ? "expired" : `was ${f.outcome}`}.
            <span className="block text-xs text-muted">
              {f.person ? `${f.person} follows up with the client` : "Follow up with the client"}
              {f.due ? ` by ${f.due}` : ""}.
            </span>
          </p>
        ))}
      </div>
    </Section>
  );
}

function stepNote(s: OnboardingStep, o: MatterOnboarding): string | null {
  if (s.kind === "conflicts") return s.done ? null : o.conflictsOnHold ? "On hold for a conflicts review" : "Clear them under Conflicts";
  if (s.kind === "staff") return s.title;
  return [s.person, s.due && !s.done ? `Due ${s.due}` : null, s.linked ? "Already on the matter" : null].filter(Boolean).join(" · ") || null;
}

function Step({ step: s, note, confirm }: { step: OnboardingStep; note: string | null; confirm: { busy: boolean; onConfirm: () => void } | null }) {
  const name = s.kind === "staff" ? (s.person ?? "Someone no longer at the firm") : s.title;
  const Icon = s.done ? CircleCheck : Circle;
  return (
    <li className="flex items-start gap-2 py-1">
      <Icon aria-hidden className={s.done ? "mt-0.5 size-4 shrink-0 text-ok" : "mt-0.5 size-4 shrink-0 text-icon"} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink">
          {name}
          <span className="sr-only">{s.done ? ", done" : ", to do"}</span>
        </span>
        {note ? <span className="block text-xs text-muted">{note}</span> : null}
      </span>
      {confirm ? (
        <Button variant="secondary" size="xs" loading={confirm.busy} aria-label={`Confirm ${name}`} onClick={confirm.onConfirm} className="shrink-0">
          Confirm
        </Button>
      ) : null}
    </li>
  );
}
