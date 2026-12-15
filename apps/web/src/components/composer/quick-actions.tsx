"use client";

import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ArrowRight, Check, FileText, Mail, PenLine, UserRound } from "lucide-react";
import type { ReactNode } from "react";

/** What each action puts in the input, for the person to finish and send. */
export const REVIEW_PROMPT =
  "Review this document. List the risks, the missing clauses and every deadline, with the words each one comes from.";
export const DEBRIEF_PROMPT =
  "Turn these meeting notes into a client debrief: a short summary, next steps with who owns each one, and a follow-up email I can send.\n\nNotes:\n";

/**
 * The first screen's three starting points, under the composer: each card shows what comes back, says what it needs,
 * and starts it in the composer (Review document and Client debrief) or opens a new agreement (Collect Signature).
 * Nothing is sent by a press. The drawings are decorative and hidden on a narrow column.
 */
export function QuickActions({
  onReview,
  onDebrief,
  onCollectSignature,
}: {
  onReview: () => void;
  onDebrief: () => void;
  /** Left out where an agreement can't be started: the card isn't shown. */
  onCollectSignature?: () => void;
}) {
  return (
    <section aria-label="Quick actions" className="@container mt-4 flex flex-col gap-3">
      <div className="flex items-baseline justify-between px-1">
        <h3 className="text-sm font-semibold text-ink-2">Quick actions</h3>
        <p className="text-xs text-muted">Type / for more</p>
      </div>
      <ul className="grid gap-3 @xl:auto-cols-fr @xl:grid-flow-col">
        <ActionCard
          title="Review document"
          description="Risks, missing clauses and deadlines in a contract or filing."
          needs="Needs a file"
          needsIcon={<FileText />}
          art={<ReviewArt />}
          onClick={onReview}
        />
        <ActionCard
          title="Client debrief"
          description="A meeting becomes a summary, next steps and a follow-up email."
          needs="Needs a client"
          needsIcon={<UserRound />}
          art={<DebriefArt />}
          onClick={onDebrief}
        />
        {onCollectSignature ? (
          <ActionCard
            title="Collect Signature"
            description="Engagement letters and NDAs, filled in and sent to sign."
            needs="Collect client signature"
            needsIcon={<PenLine />}
            art={<SignatureArt />}
            onClick={onCollectSignature}
          />
        ) : null}
      </ul>
    </section>
  );
}

function ActionCard({
  title,
  description,
  needs,
  needsIcon,
  art,
  onClick,
}: {
  title: string;
  description: string;
  needs: string;
  needsIcon: ReactNode;
  art: ReactNode;
  onClick: () => void;
}) {
  return (
    <li className="flex min-w-0">
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "group flex w-full cursor-pointer flex-col rounded-2xl border border-line-strong bg-card p-2 text-left transition-[border-color,box-shadow,transform] duration-[var(--dur-slow)] ease-out",
          "hover:border-cta-line hover:shadow-raise motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0",
          FOCUS_RING,
        )}
      >
        <span
          aria-hidden
          className="relative hidden h-[136px] w-full shrink-0 overflow-hidden rounded-xl border border-line bg-surface bg-[radial-gradient(var(--line-ink)_0.75px,transparent_0.75px)] bg-size-[12px_12px] @xl:block"
        >
          {art}
        </span>
        <span className="flex flex-1 flex-col gap-1 px-2 pt-2 @xl:pt-3">
          <span className="text-base font-semibold">{title}</span>
          <span className="text-sm text-muted">{description}</span>
        </span>
        <span className="flex items-center justify-between gap-2 px-2 pt-2 pb-1 text-xs text-muted @xl:pt-3">
          <span className="flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
            {needsIcon}
            <span className="truncate">{needs}</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-icon transition-[transform,color] duration-[var(--dur-slow)] ease-out group-hover:text-cta-ink motion-safe:group-hover:translate-x-0.5" />
        </span>
      </button>
    </li>
  );
}

// -------------------------------------------------------------------------------------------------------------------
// The drawings: small pieces of the real thing on a dotted sheet, which part a little as the card is pointed at.

const SHEET = "absolute border border-line bg-card shadow-float transition-transform duration-[var(--dur-slow)] ease-out";
const MOVE = {
  up: "motion-safe:group-hover:-translate-x-[3px] motion-safe:group-hover:-translate-y-[3px]",
  left: "motion-safe:group-hover:-translate-x-1.5",
  down: "motion-safe:group-hover:-translate-x-[3px] motion-safe:group-hover:translate-y-[3px]",
};

/** A line of text, drawn: its length as a share of the sheet. */
function Line({ w, className }: { w: number; className?: string }) {
  return <span style={{ width: `${w}%` }} className={cn("block h-1 shrink-0 rounded-full bg-surface-strong", className)} />;
}

function Flag({ className, dot, children }: { className: string; dot: string; children: ReactNode }) {
  return (
    <span className={cn(SHEET, "flex h-6 items-center gap-1.5 rounded-full px-2 text-[10.5px] font-medium whitespace-nowrap text-ink-2", className)}>
      <span className={cn("size-1.5 rounded-full", dot)} />
      {children}
    </span>
  );
}

/** A contract with two marked passages, and what was found. */
function ReviewArt() {
  return (
    <>
      <span className={cn(SHEET, "top-4 left-4 flex h-[150px] w-28 flex-col gap-1.5 rounded-sm p-3")}>
        <Line w={56} className="bg-ink-2" />
        <Line w={100} />
        <Line w={86} />
        <span className="flex h-3 items-center rounded-xs bg-warn-soft px-1">
          <Line w={84} className="bg-warn-mark opacity-60" />
        </span>
        <Line w={94} />
        <Line w={72} />
        <span className="flex h-3 items-center rounded-xs bg-danger-soft px-1">
          <Line w={62} className="bg-danger-mark opacity-50" />
        </span>
        <Line w={90} />
      </span>
      <Flag className={cn("top-6 right-3", MOVE.up)} dot="bg-warn-mark">Uncapped indemnity</Flag>
      <Flag className={cn("top-14 right-6", MOVE.left)} dot="bg-danger-mark">No governing law</Flag>
      <Flag className={cn("top-[88px] right-3", MOVE.down)} dot="bg-cta">Notice due Mar 3</Flag>
    </>
  );
}

const WAVE = [8, 14, 20, 12, 6, 16, 22, 10, 5, 13, 18, 9, 15, 7, 12, 5, 8, 4];

/** A recorded call beside the next steps it became. */
function DebriefArt() {
  return (
    <>
      <span className={cn(SHEET, "top-4 left-3 flex w-32 flex-col gap-2 rounded-md p-2.5", MOVE.up)}>
        <span className="flex items-center gap-1.5 text-[9.5px] font-semibold text-ink-2">
          <span className="flex size-[18px] items-center justify-center rounded-full bg-cta-soft-hover text-[7.5px] text-cta-ink">RM</span>
          Strategy call
          <span className="ml-auto size-1.5 rounded-full bg-danger-mark" />
        </span>
        <span className="flex h-[22px] items-center gap-0.5">
          {WAVE.map((h, i) => (
            <span
              key={i}
              style={{ height: h }}
              className={cn("w-[3px] rounded-full", i > 13 ? "bg-logo-pale" : h > 15 ? "bg-logo-base" : h > 9 ? "bg-logo-mid" : "bg-logo-light")}
            />
          ))}
        </span>
      </span>
      <span className={cn(SHEET, "top-[42px] right-3 flex w-[118px] flex-col gap-1.5 rounded-md p-2.5", MOVE.down)}>
        <span className="text-[9.5px] font-semibold text-ink-2">Next steps</span>
        {[78, 60].map((w) => (
          <span key={w} className="flex items-center gap-1.5">
            <span className="flex size-3 shrink-0 items-center justify-center rounded-full bg-cta text-cta-fg">
              <Check strokeWidth={4} className="size-2" />
            </span>
            <Line w={w} />
          </span>
        ))}
        <span className="flex items-center gap-1 text-[9px] font-medium text-cta-ink">
          <Mail className="size-2.5 shrink-0" />
          Follow-up email
        </span>
      </span>
    </>
  );
}

/** An engagement letter with its blanks filled and signed, and the templates behind it. */
function SignatureArt() {
  return (
    <>
      <span className={cn(SHEET, "top-4 left-4 flex h-[150px] w-36 flex-col gap-1.5 rounded-sm p-3 text-[9px] text-ink-2")}>
        <span className="text-[7.5px] font-semibold tracking-wider text-muted">ENGAGEMENT LETTER</span>
        <span className="flex items-center gap-1">
          Dear
          <span className="flex h-3.5 items-center rounded-full bg-cta-soft px-1.5 font-semibold text-cta-ink">Mike Alex</span>
        </span>
        <Line w={100} />
        <span className="flex items-center gap-1">
          Fee
          <span className="flex h-3.5 items-center rounded-full border border-dashed border-logo-mid px-1.5 text-cta-ink">fixed · monthly</span>
        </span>
        <svg viewBox="0 0 70 20" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-[70px] stroke-cta-ink">
          <path d="M3 14c4-8 7-10 8-6s-3 9 1 7 6-11 9-8-2 8 2 6 5-6 8-5 1 5 5 4 6-4 9-3 5 2 8 1" />
        </svg>
      </span>
      <span className={cn(SHEET, "top-[22px] right-6 h-[74px] w-14 rounded-sm opacity-50", MOVE.up)} />
      <span className={cn(SHEET, "top-7 right-[18px] h-[74px] w-14 rounded-sm opacity-75", MOVE.left)} />
      <span className={cn(SHEET, "top-[34px] right-3 flex h-[74px] w-14 flex-col gap-1.5 rounded-sm p-2 text-[8px] font-semibold text-ink-2")}>
        <FileText className="size-3.5 text-cta" />
        NDA
        <Line w={100} />
        <Line w={70} />
      </span>
    </>
  );
}
