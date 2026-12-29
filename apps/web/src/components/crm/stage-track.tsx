"use client";

import { changedAgo, daysInStage, isStalled, REQUIRABLE_PROPERTIES, type RequirableProperty } from "@spector/core";
import { clsx } from "clsx";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { moveMatter, type MoveResult } from "@/app/(paper)/(app)/matters/actions";
import { closesOrReopens, closingHref } from "@/lib/closing";
import { VIEW_ONLY } from "@/lib/view-only";
import type { MatterDetail, Pipeline, Stage } from "@/server/crm/matter-record";
import { Badge, Button, IconButton, Spinner, Tip } from "../ui";
import { useAnnounce, type PropertyChoices } from "./properties";
import { RequiredDialog, type Refused, type RequiredAsk } from "./required-dialog";

/*
 * Where a matter stands, as a path of its stages: intake from New lead to Closed, and once it's open,
 * its practice area's own stages beneath. A stage is a button: the matter moves there at once when
 * nothing stands in the way, and otherwise the track says what does (Open waits for cleared conflicts
 * and a signed engagement) or asks for what the stage needs. Closing an open matter, and opening a
 * closed one again, happen on its closing page. The database has the last word on every move. Each track is one stop for the keyboard; the arrows walk its stages.
 */

type Track = "intake" | "work";
export type Blocker = "conflicts" | "engagement";

/** Why a move didn't happen, as the track and the board say it. not_ready: what the database found missing. */
export type Refusal =
  | { reason: "not_ready"; blockers: Blocker[] }
  | { reason: "changed"; stage: string | null; by: string | null; at: string | null; seen: string }
  | { reason: "taken"; property: RequirableProperty; by: string | null; at: string | null; seen: string }
  | { reason: "stale" | "missing" | "failed" | "closing" | "reopening" | "view_only" };

const LABEL = Object.fromEntries(REQUIRABLE_PROPERTIES.map((p) => [p.value, p.label.toLowerCase()])) as Record<RequirableProperty, string>;

export function toRefusal(result: Exclude<MoveResult, { ok: true } | { reason: "required" }> | Refused): Refusal {
  const seen = new Date().toISOString();
  switch (result.reason) {
    case "not_ready":
      return { reason: "not_ready", blockers: result.blockers };
    case "changed":
      return { reason: "changed", stage: result.stage?.name ?? null, by: result.by, at: result.at, seen };
    case "taken":
      return { reason: "taken", property: result.property, by: result.by, at: result.at, seen };
    default:
      return { reason: result.reason };
  }
}

/**
 * What Open still waits for, as a refusal says it: what the database found missing, until the page's
 * own reading of the matter changes (it reads again after the refusal, and as the person clears
 * conflicts or signs the engagement); from then on, the page's. A page read before someone sent the
 * conflicts back still says what's missing.
 */
export function useOpenBlockers(page: Blocker[], refused: Blocker[]): Blocker[] {
  const key = page.join();
  const [read, setRead] = useState({ key, changed: false });
  if (read.key !== key) setRead({ key, changed: true });
  return read.changed || read.key !== key ? page : refused;
}

export function StageTrack({
  matter,
  intake,
  work,
  now,
  timeZone,
  choices,
  readOnly = false,
  onGoTo,
}: {
  matter: MatterDetail;
  intake: Pipeline;
  work: Pipeline | null;
  now: string;
  timeZone: string;
  /** Who and what the dialog for a stage's required properties offers. */
  choices: PropertyChoices;
  /** A deleted matter's: where it stands, with nothing to press. */
  readOnly?: boolean;
  /** Takes the keyboard to what stands in Open's way. */
  onGoTo: (blocker: Blocker) => void;
}) {
  const announce = useAnnounce();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // A move the matter will likely make shows at once; the record read again is the truth.
  const [placed, place] = useOptimistic(
    { intake: matter.intakeStageId, work: matter.workStageId },
    (shown: { intake: string; work: string | null }, next: { track: Track; id: string }) => ({ ...shown, [next.track]: next.id }),
  );
  /** The stage being asked about, while the database answers. */
  const [asking, setAsking] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ track: Track; what: Refusal; n: number } | null>(null);
  const [ask, setAsk] = useState<(RequiredAsk & { track: Track }) | null>(null);
  const opened = useRef(0);
  /** The stage the person pressed: the dialog hands the keyboard back to it. */
  const pressed = useRef<HTMLButtonElement | null>(null);

  const filled: Record<RequirableProperty, boolean> = {
    practice_area: Boolean(matter.practiceArea?.trim()),
    jurisdiction: Boolean(matter.jurisdiction?.trim()),
    fee_terms: matter.feeTerms !== null,
    lead_id: matter.leadId !== null,
    originating_id: matter.originatingId !== null,
  };
  const blockers: Blocker[] = [];
  if (matter.conflictsStatus !== "cleared") blockers.push("conflicts");
  if (matter.engagementStatus !== "signed") blockers.push("engagement");

  const refuse = (track: Track, what: Refusal) => setRefusal((r) => ({ track, what, n: (r?.n ?? 0) + 1 }));

  const go = (track: Track, target: Stage, button: HTMLButtonElement) => {
    if (pending) return;
    const seen = track === "intake" ? matter.intakeStageId : matter.workStageId;
    if (target.id === seen) return;
    pressed.current = button;
    // Only a move that will likely go through shows before the answer: a refusal shouldn't flicker.
    const likely =
      !(track === "intake" && closesOrReopens(matter, target.kind)) && !(target.kind === "open" && blockers.length) && target.required.every((p) => filled[p]);
    // Outside the transition, so it shows now: what's set inside one waits for the whole move.
    if (!likely) setAsking(target.id);
    startTransition(async () => {
      if (likely) place({ track, id: target.id });
      let result: MoveResult;
      try {
        result = await moveMatter({ id: matter.id, stageId: target.id, expectedStageId: seen });
      } catch {
        result = { ok: false, reason: "failed" };
      }
      setAsking(null);
      if (result.ok) {
        setRefusal(null);
        announce(`Moved to ${target.name}`);
      } else if (result.reason === "required") {
        setRefusal(null);
        setAsk({ key: ++opened.current, track, stage: { id: target.id, name: target.name }, missing: result.missing, expected: seen });
      } else if (result.reason === "closing" || result.reason === "reopening") {
        // It has a page of its own.
        setRefusal(null);
        router.push(closingHref(matter.id));
      } else {
        refuse(track, toRefusal(result));
      }
    });
  };

  // How long it has sat where it is: in the practice area's stages once open, in intake before.
  const live: Track = work && placed.work ? "work" : "intake";
  const livePipeline = live === "work" ? work! : intake;
  const liveStage = livePipeline.stages.find((s) => s.id === placed[live]);
  const moved = placed[live] !== (live === "work" ? matter.workStageId : matter.intakeStageId);
  const enteredAt = live === "work" ? matter.workEnteredAt : matter.intakeEnteredAt;
  const dwell = matter.status === "closed" || !liveStage || !enteredAt ? null : (
    <Dwell stage={liveStage} enteredAt={enteredAt} moved={moved} now={now} timeZone={timeZone} />
  );

  const note = (track: Track) =>
    refusal && refusal.track === track ? (
      <RefusalNote
        key={refusal.n}
        what={refusal.what}
        matterName={matter.name}
        closing={closingHref(matter.id)}
        blockers={blockers}
        timeZone={timeZone}
        onGoTo={onGoTo}
        onDismiss={() => setRefusal(null)}
      />
    ) : null;

  return (
    <section aria-label="Stages" className="flex flex-col gap-2 pt-3">
      <TrackHead label="Intake" dwell={live === "intake" ? dwell : null} />
      <StageBar label="Intake stages" pipeline={intake} current={placed.intake} asking={asking} busy={pending} onPick={readOnly ? undefined : (s, el) => go("intake", s, el)} />
      {note("intake")}
      {work && placed.work ? (
        <>
          <TrackHead label={work.name} dwell={dwell} className="mt-2" />
          <StageBar
            label={`${work.name} stages`}
            pipeline={work}
            current={placed.work}
            asking={asking}
            busy={pending}
            onPick={readOnly ? undefined : (s, el) => go("work", s, el)}
          />
          {note("work")}
        </>
      ) : null}

      <RequiredDialog
        matter={{ id: matter.id, name: matter.name }}
        ask={ask}
        choices={choices}
        returnTo={() => pressed.current}
        onAsk={(missing) => setAsk((a) => (a ? { ...a, missing } : a))}
        onClose={() => setAsk(null)}
        onMoved={(stage) => {
          setAsk(null);
          setRefusal(null);
          announce(`Moved to ${stage}`);
        }}
        onRefused={(result) => {
          const track = ask?.track ?? "intake";
          setAsk(null);
          refuse(track, toRefusal(result));
        }}
      />
    </section>
  );
}

function TrackHead({ label, dwell, className }: { label: string; dwell: React.ReactNode; className?: string }) {
  return (
    <div className={clsx("flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1", className)}>
      <p className="text-xs font-medium text-muted">{label}</p>
      {dwell}
    </div>
  );
}

/** "In Conflicts for 5 days", and Stalled once that's longer than the stage allows. */
function Dwell({ stage, enteredAt, moved, now, timeZone }: { stage: Stage; enteredAt: string; moved: boolean; now: string; timeZone: string }) {
  // A move just made started the count again.
  const days = moved ? 0 : daysInStage(enteredAt, new Date(now), timeZone);
  const where = stage.kind === "open" ? "Open" : `In ${stage.name}`;
  const text = days === 0 ? (stage.kind === "open" ? "Opened today" : `${where} since today`) : `${where} for ${days} ${days === 1 ? "day" : "days"}`;
  const stalled = !moved && isStalled(enteredAt, stage.stalledAfterDays, new Date(now), timeZone);
  return (
    <div className="flex items-center gap-2">
      <p className="text-xs text-ink-2 tabular-nums">{text}</p>
      {stalled ? (
        <Tip label={`Matters stall in ${stage.name} after ${stage.stalledAfterDays} ${stage.stalledAfterDays === 1 ? "day" : "days"}`} side="top">
          <span className="inline-flex">
            <Badge tone="warn">Stalled</Badge>
          </span>
        </Tip>
      ) : null}
    </div>
  );
}

const SEGMENT =
  "flex h-8 min-w-max flex-1 basis-0 items-center justify-center gap-1.5 px-3 text-[13px] whitespace-nowrap transition-colors duration-[var(--dur-fast)] outline-none first:rounded-l-md last:rounded-r-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta [&>svg]:size-3.5 [&>svg]:shrink-0";

const TONE = {
  done: "bg-cta-soft text-cta-ink hover:bg-cta-soft-hover",
  current: "bg-cta font-medium text-cta-fg",
  ahead: "bg-surface text-ink-2 hover:bg-surface-strong hover:text-ink",
} as const;

/** The same path with nothing to press: a deleted matter's. */
const STILL = { done: "bg-cta-soft text-cta-ink", current: "bg-cta font-medium text-cta-fg", ahead: "bg-surface text-ink-2" } as const;

/** One pipeline's stages, as a path. One stop for Tab: the stage last focused, else where the matter is. */
function StageBar({
  label,
  pipeline,
  current,
  asking,
  busy,
  onPick,
}: {
  label: string;
  pipeline: Pipeline;
  current: string | null;
  asking: string | null;
  /** A move is on its way: the track waits for it before taking another. */
  busy: boolean;
  /** Absent on a deleted matter: the stages are a list, not buttons. */
  onPick?: (stage: Stage, button: HTMLButtonElement) => void;
}) {
  const [stop, setStop] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const { stages } = pipeline;
  const at = stages.findIndex((s) => s.id === current);
  const tabStop = stop && stages.some((s) => s.id === stop) ? stop : (stages[Math.max(at, 0)]?.id ?? null);

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: stages.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const stage = stages[Math.min(Math.max(next, 0), stages.length - 1)];
    if (stage) buttons.current.get(stage.id)?.focus();
  };

  const stateOf = (i: number) => (at === -1 || i > at ? "ahead" : i === at ? "current" : "done");
  if (!onPick) {
    return (
      // Nothing in it to press, so it takes the focus itself where it's too wide and scrolls.
      <ol tabIndex={0} aria-label={label} className="scroll-quiet -m-1 flex gap-0.5 overflow-x-auto p-1">
        {stages.map((s, i) => {
          const state = stateOf(i);
          return (
            <li key={s.id} aria-current={state === "current" ? "step" : undefined} className={clsx(SEGMENT, STILL[state])}>
              {state === "done" ? <Check aria-hidden /> : null}
              {s.name}
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    // Room around the path, so a focused stage's ring isn't cut off where the path scrolls.
    <div role="toolbar" aria-label={label} aria-busy={busy || undefined} className="scroll-quiet -m-1 flex gap-0.5 overflow-x-auto p-1 aria-busy:cursor-progress">
      {stages.map((s, i) => {
        const state = stateOf(i);
        return (
          <button
            key={s.id}
            ref={(el) => {
              if (el) buttons.current.set(s.id, el);
              else buttons.current.delete(s.id);
            }}
            type="button"
            tabIndex={s.id === tabStop ? 0 : -1}
            aria-current={state === "current" ? "step" : undefined}
            aria-busy={asking === s.id || undefined}
            onFocus={() => setStop(s.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={(e) => onPick(s, e.currentTarget)}
            className={clsx(SEGMENT, TONE[state])}
          >
            {state === "done" ? <Check aria-hidden /> : null}
            {s.name}
            {asking === s.id ? <Spinner className="size-3!" /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Why the matter didn't move, and what to do: for Open, what's still missing, kept up to date as it's done. */
function RefusalNote({
  what,
  matterName,
  closing,
  blockers,
  timeZone,
  onGoTo,
  onDismiss,
}: {
  what: Refusal;
  matterName: string;
  /** Where it closes and opens again. */
  closing: string;
  blockers: Blocker[];
  timeZone: string;
  onGoTo: (blocker: Blocker) => void;
  onDismiss: () => void;
}) {
  const ago = (at: string | null, seen: string) => (at ? ` ${changedAgo(new Date(at), new Date(seen), timeZone)}` : "");
  const missing = useOpenBlockers(blockers, what.reason === "not_ready" ? what.blockers : blockers);
  let tone: "warn" | "info" | "danger" = "info";
  let body: React.ReactNode;
  switch (what.reason) {
    case "not_ready":
      tone = "warn";
      body = (
        <>
          <p className="font-medium text-ink">{matterName} can&apos;t open yet.</p>
          {missing.length ? (
            <ul className="mt-1 flex flex-col gap-0.5">
              {missing.includes("conflicts") ? (
                <li className="flex flex-wrap items-center gap-x-2 text-ink-2">
                  Conflicts aren&apos;t cleared.
                  <Button variant="link" size="sm" onClick={() => onGoTo("conflicts")}>
                    Go to Conflicts
                  </Button>
                </li>
              ) : null}
              {missing.includes("engagement") ? (
                <li className="flex flex-wrap items-center gap-x-2 text-ink-2">
                  The engagement isn&apos;t signed.
                  <Button variant="link" size="sm" onClick={() => onGoTo("engagement")}>
                    Go to Engagement
                  </Button>
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="mt-0.5 text-ink-2">Everything it needs is in place now: move it to Open again.</p>
          )}
        </>
      );
      break;
    case "changed":
      body = (
        <p className="text-ink">
          {what.by ?? "Someone else"} moved it{what.stage ? ` to ${what.stage}` : ""}
          {ago(what.at, what.seen)}.
        </p>
      );
      break;
    case "taken":
      body = (
        <p className="text-ink">
          {what.by ?? "Someone else"} set the {LABEL[what.property]}
          {ago(what.at, what.seen)}, so the matter didn&apos;t move. Check it, then move it again.
        </p>
      );
      break;
    case "stale":
      body = <p className="text-ink">That stage changed while you were here. The stages are up to date now.</p>;
      break;
    case "closing":
    case "reopening":
      body = (
        <p className="text-ink">
          {what.reason === "closing" ? "An open matter closes through its checklist." : "A closed matter opens again with a reason."}{" "}
          <Link href={closing} className="rounded-sm text-cta-ink underline-offset-[3px] hover:underline">
            {what.reason === "closing" ? "Go to the checklist" : "Go to its closing"}
          </Link>
        </p>
      );
      break;
    case "view_only":
      body = <p className="text-ink">{VIEW_ONLY.matter}</p>;
      break;
    case "missing":
      tone = "danger";
      body = <p className="text-ink">This matter was deleted, or you no longer have access to it.</p>;
      break;
    case "failed":
      tone = "danger";
      body = <p className="text-ink">Couldn&apos;t move the matter. Try again.</p>;
      break;
  }
  return (
    <div
      role="alert"
      className={clsx(
        "flex items-start gap-2 rounded-md border py-2 pr-1.5 pl-3 text-sm animate-fade",
        tone === "warn" ? "border-warn-line bg-warn-soft" : tone === "danger" ? "border-[#f3c6cf] bg-danger-soft" : "border-line bg-surface",
      )}
    >
      <div className="min-w-0 flex-1">{body}</div>
      <IconButton label="Dismiss" size="xs" onClick={onDismiss}>
        <X aria-hidden />
      </IconButton>
    </div>
  );
}
