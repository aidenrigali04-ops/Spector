"use client";

import { exactTime } from "@spector/core";
import { Lock, PauseCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { decideRecheck, type RecheckResult } from "@/app/(paper)/(app)/matters/actions";
import { VIEW_ONLY } from "@/lib/view-only";
import type { ConflictRecheck, MatterDetail } from "@/server/crm/matter-record";
import { Button, Textarea } from "../ui";
import { useAnnounce } from "./properties";
import { PARTY_ROLE } from "./record-parts";

/*
 * A party added after a matter's conflicts were cleared. The matter stays cleared and goes on hold;
 * the conflicts reviewer is asked, privately, whether to reopen the check. Everyone reading the matter
 * sees the hold and who decides. Only those asked see the party, what it matched among the cleared
 * parties, and the answers with their reasons. Nothing here decides on its own: a match is a reason to
 * look, and no match is no clearance.
 */

const BASIS: Record<ConflictRecheck["matches"][number]["basis"], string> = {
  same_record: "the same record as",
  name: "the same name as",
  alias: "a name in common with",
};
const ANSWERED: Record<Exclude<ConflictRecheck["status"], "open">, string> = {
  reopened: "Reopened the check",
  kept: "Kept cleared",
  superseded: "No longer asked",
};
const FAILED: Record<Exclude<RecheckResult, { ok: true }>["reason"], string> = {
  missing: "You're no longer asked about this party change.",
  decided: "Someone has already answered this. The matter shows what they decided.",
  reason: "Say why before you decide.",
  walled: "A party on this matter is behind a wall you're not on. Someone who can see every party answers this.",
  invalid: "Keep the reason under 2,000 characters.",
  view_only: VIEW_ONLY.matter,
  failed: "Couldn't save. Try again.",
};

const names = (list: string[]) => (list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`);

/** The hold, as the team sees it: that the matter waits, and for whom. */
export function ConflictsHold({ matter }: { matter: MatterDetail }) {
  if (!matter.conflictsOnHold) return null;
  const asked = matter.conflictRechecks.some((r) => r.status === "open");
  return (
    <p className="flex items-start gap-1.5 text-sm font-medium text-warn">
      <PauseCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
      {asked
        ? "On hold: a party was added after conflicts were cleared. You're asked whether to reopen the check."
        : matter.conflictsReviewers.length
          ? `On hold: a party was added after conflicts were cleared. ${names(matter.conflictsReviewers)} decides whether to reopen the check.`
          : "On hold: a party was added after conflicts were cleared. The firm's conflicts reviewer decides whether to reopen the check."}
    </p>
  );
}

/** What the reviewer is asked, and what they and others answered before. Empty for everyone else. */
export function ConflictRechecks({ matter, timeZone, readOnly }: { matter: MatterDetail; timeZone: string; readOnly: boolean }) {
  const open = matter.conflictRechecks.filter((r) => r.status === "open");
  const answered = matter.conflictRechecks.filter((r) => r.status !== "open");
  if (!open.length && !answered.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {open.map((r) => (
        <OpenRecheck key={r.id} recheck={r} timeZone={timeZone} readOnly={readOnly} />
      ))}
      {answered.length ? (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none">Earlier party changes ({answered.length})</summary>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {answered.map((r) => (
              <li key={r.id}>
                <span className="font-medium text-ink-2">{r.partyName ?? "A party you can't see"}</span>, {PARTY_ROLE[r.role].toLowerCase()}:{" "}
                {ANSWERED[r.status as Exclude<ConflictRecheck["status"], "open">]}
                {r.decidedBy ? ` · ${r.decidedBy}` : null}
                {r.decidedAt ? (
                  <>
                    {" · "}
                    <time dateTime={r.decidedAt}>{exactTime(new Date(r.decidedAt), timeZone)}</time>
                  </>
                ) : null}
                {r.reason ? <p className="mt-0.5 text-ink-2">{r.reason}</p> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function OpenRecheck({ recheck: r, timeZone, readOnly }: { recheck: ConflictRecheck; timeZone: string; readOnly: boolean }) {
  const announce = useAnnounce();
  const [reason, setReason] = useState("");
  const [doing, setDoing] = useState<"reopen" | "keep" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const label = r.partyName ?? "A party you can't see";

  const decide = (decision: "reopen" | "keep") => {
    if (doing) return;
    if (!reason.trim()) {
      setFailure(FAILED.reason);
      return;
    }
    setDoing(decision);
    setFailure(null);
    startTransition(async () => {
      let result: RecheckResult;
      try {
        result = await decideRecheck({ id: r.id, decision, reason });
      } catch {
        result = { ok: false, reason: "failed" };
      }
      setDoing(null);
      if (result.ok) announce(decision === "reopen" ? "Conflict check reopened" : "Kept cleared");
      else setFailure(FAILED[result.reason]);
    });
  };

  return (
    <section aria-label={`Party change: ${label}`} className="rounded-md border border-line px-2.5 py-2">
      <p className="text-sm text-ink">
        {r.partyName ? <span className="font-medium">{r.partyName}</span> : <span className="inline-flex items-center gap-1 text-ink-2"><Lock aria-hidden className="size-3.5" />{label}</span>}
        <span className="text-muted">, added as {PARTY_ROLE[r.role].toLowerCase()}</span>
      </p>
      {r.aliases.length ? <p className="text-xs text-muted">Also known as {r.aliases.join(", ")}</p> : null}
      <p className="mt-1 text-xs text-muted">
        {r.askedBy ? `${r.askedBy} added them ` : "Added "}
        <time dateTime={r.createdAt}>{exactTime(new Date(r.createdAt), timeZone)}</time>
        {r.clearance ? (
          <>
            , after conflicts were cleared{r.clearance.decidedBy ? ` by ${r.clearance.decidedBy}` : ""} on{" "}
            <time dateTime={r.clearance.decidedAt}>{exactTime(new Date(r.clearance.decidedAt), timeZone)}</time>
          </>
        ) : null}
        .
      </p>
      {r.matches.length ? (
        <ul aria-label="Compared with the cleared parties" className="mt-1.5 flex flex-col gap-0.5 text-xs text-ink-2">
          {r.matches.map((m, i) => (
            <li key={i}>
              Shares {BASIS[m.basis]} {m.name ?? "a party you can't see"}
              {m.as === "client" ? ", the client" : m.role ? `, ${PARTY_ROLE[m.role].toLowerCase()}` : ""}.
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-xs text-ink-2">No record, name or alias in common with the cleared parties. That isn&apos;t a clearance: decide as you would for any new name.</p>
      )}
      {readOnly ? null : (
        <div className="mt-2 flex flex-col gap-2">
          <Textarea
            aria-label={`Why, for ${label}`}
            placeholder="Why: kept with your answer, and seen only by those asked"
            rows={2}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" loading={doing === "reopen"} onClick={() => decide("reopen")}>
              Reopen the check
            </Button>
            <Button size="sm" variant="secondary" loading={doing === "keep"} onClick={() => decide("keep")}>
              Keep cleared
            </Button>
          </div>
        </div>
      )}
      {failure ? (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {failure}
        </p>
      ) : null}
    </section>
  );
}
