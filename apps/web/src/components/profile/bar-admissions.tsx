"use client";

import { US_STATES } from "@spector/core";
import { useState, useTransition } from "react";
import { addBarAdmission, removeBarAdmission, type BarAnswer } from "@/app/(paper)/(app)/settings/profile/actions";
import { Section } from "@/components/settings/settings-form";
import { Button } from "@/components/ui";
import type { OwnBarAdmission } from "@/server/member-profiles";
import { BarFields } from "./bar-fields";

const nameOf = (code: string) => US_STATES.find((s) => s.code === code)?.name ?? code;
const EMPTY = { state: "", barNumber: "", admittedYear: "" };

/** A lawyer's bar admissions: what they entered, and what Spector's check found. One checked admission lists them. */
export function BarAdmissions({ admissions, name }: { admissions: OwnBarAdmission[]; name: string }) {
  const [draft, setDraft] = useState(EMPTY);
  const [answer, setAnswer] = useState<BarAnswer | null>(null);
  const [pending, start] = useTransition();
  const errors = answer && !answer.ok ? (answer.errors ?? {}) : {};
  const add = () =>
    start(async () => {
      const a = await addBarAdmission(draft);
      setAnswer(a);
      if (a.ok) setDraft(EMPTY);
    });
  const remove = (id: string) =>
    start(async () => {
      const r = await removeBarAdmission(id);
      setAnswer(r.ok ? null : { ok: false, message: r.message });
    });
  return (
    <Section id="profile-bar" title="Bar admissions" description="We check each one against the state bar's records. One checked admission puts a public page in the directory. Your bar number is never shown.">
      <div className="flex flex-col gap-5">
        {admissions.length > 0 ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {admissions.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    {nameOf(a.state)}
                    {a.admittedYear ? `, ${a.admittedYear}` : ""}
                  </p>
                  <p className="text-muted">Bar number {a.barNumber}</p>
                  {a.status === "rejected" ? <p className="mt-1 text-danger">{a.note ?? "We couldn't match this to the state bar's records. Remove it and check the number."}</p> : null}
                  {a.status === "verified" && a.verifiedName && a.verifiedName.trim().toLowerCase() !== name.trim().toLowerCase() ? (
                    <p className="mt-1 text-danger">Checked under the name {a.verifiedName}. Remove it and add it again to have it checked under your new name.</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-3">
                  <span className={a.status === "verified" ? "font-medium text-ok" : a.status === "rejected" ? "font-medium text-danger" : "text-muted"}>
                    {a.status === "verified" ? "Verified" : a.status === "rejected" ? "Not matched" : "Waiting to be checked"}
                  </span>
                  <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => remove(a.id)} aria-label={`Remove ${nameOf(a.state)}`}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        <BarFields value={draft} errors={errors} onChange={setDraft} />
        {answer && !answer.ok && answer.message ? (
          <p role="alert" className="text-sm text-danger">
            {answer.message}
          </p>
        ) : null}
        <div>
          <Button type="button" variant="secondary" disabled={pending} onClick={add}>
            Add admission
          </Button>
        </div>
      </div>
    </Section>
  );
}
