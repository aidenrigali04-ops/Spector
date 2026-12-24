"use client";

import { consultLine, practiceLabel, studentLine, suggestedHeadline, termLabel, type Experience, type MeetId, type OnboardingRole, type PracticeAreaId } from "@spector/core";
import { clsx } from "clsx";
import { ChevronUp, CircleDashed, Clock } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { initialsOf } from "@/components/profile/profile-card";
import { meetList, stateList } from "@/components/directory/person";
import "@/components/auth/auth.css";

/*
 * Onboarding's right side (S2, S5): the person's own page, filling in as they answer. It is laid out like the public
 * page (components/directory/profile-view.tsx) and shows only what they typed; what isn't answered yet is a quiet bar.
 * The last step for someone not claiming a page shows an answer in the length and citation style they pick instead.
 * It repeats the form, so it is hidden from screen readers.
 */

export interface LivePageProps {
  name: string;
  role: OnboardingRole | null;
  title: string | null;
  firmName: string;
  school: string;
  schoolYear: string | null;
  internTerm: string | null;
  practiceAreas: readonly PracticeAreaId[];
  /** They came to claim a page: it is for clients or firms, not only their colleagues. */
  claims: boolean;
  /** States with a bar number typed in. */
  barStates: string[];
  /** The bar step is behind them. */
  barAsked: boolean;
  /** Their photo, still only in this browser. */
  photo: string | null;
  headline: string;
  bio: string;
  experience: readonly Experience[];
  consultFee: number | null;
  consultMinutes: number | null;
  meets: readonly MeetId[];
}

export interface SampleAnswerProps {
  length: "short" | "standard";
  citations: "bluebook" | "plain";
  state: string | null;
}

/** The panel beside the form on a wide screen. */
export function LivePanel({ caption, note, children }: { caption: string; note: string; children: ReactNode }) {
  return (
    <div aria-hidden="true" data-live-page="" className="sticky top-0 h-dvh min-h-[40rem] py-3 pr-3 max-lg:hidden">
      <div className="flex h-full items-center justify-center overflow-hidden rounded-[20px] bg-cta px-8 py-10 xl:px-14">
        <div className="flex w-full max-w-[35rem] flex-col gap-4">
          <p className="text-[15px] font-medium text-white">{caption}</p>
          {children}
          <p className="text-[14px] text-white">{note}</p>
        </div>
      </div>
    </div>
  );
}

/** On a phone the same page sits in a bar at the bottom of the screen, opened with a press. */
export function LiveDrawer({ caption, name, line, children }: { caption: string; name: string; line: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <aside aria-label={caption} data-bottom-bar className="sticky bottom-0 z-10 -mx-5 mt-8 border-t border-line bg-paper sm:-mx-10 lg:hidden">
      {/* Longer than the screen once there's a page to show, so the arrow keys can scroll it too. */}
      <div id={id} hidden={!open} role="group" aria-label={caption} tabIndex={0} className="max-h-[60dvh] overflow-y-auto bg-cta p-4 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white">
        {children}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-16 w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--cta)] sm:px-10"
      >
        <Initials name={name} className="size-10 text-[15px]" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">{caption}</span>
          <span className="block truncate text-[13px] text-muted">{[name.trim(), line].filter(Boolean).join(", ") || "Fills in as you answer"}</span>
        </span>
        <span className="text-sm font-medium text-cta-ink">{open ? "Hide" : "Show"}</span>
        <ChevronUp aria-hidden className={clsx("size-4 text-cta-ink transition-transform duration-[var(--dur-fast)] motion-reduce:transition-none", open && "rotate-180")} />
      </button>
    </aside>
  );
}

function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={clsx("grid shrink-0 place-items-center rounded-full bg-[#dbe5ff] font-semibold text-cta-ink", className)}>
      {name.trim() ? initialsOf(name) : null}
    </span>
  );
}

/** The line under the name, from the answers so far. */
export function liveLine(p: Pick<LivePageProps, "role" | "title" | "firmName" | "school" | "schoolYear">): string {
  if (p.role === "student") return p.school.trim() || p.schoolYear ? studentLine(p.school.trim(), p.schoolYear) : "Law student";
  return [p.title, p.firmName.trim()].filter(Boolean).join(" at ");
}

export function LivePage(p: LivePageProps) {
  const student = p.role === "student";
  const forClients = p.claims && p.role === "attorney";
  const line = liveLine(p);
  const headline = p.claims ? p.headline.trim() : "";
  const done = p.claims ? p.experience.filter((e) => e.title.trim()) : [];
  return (
    <div className="flex flex-col gap-6 rounded-2xl bg-white p-6 shadow-[0_24px_60px_-24px_rgb(8_26_90/0.55)] sm:p-8">
      <div className="flex items-center gap-4 sm:gap-5">
        {p.photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- the person's own photo, still only in this browser
          <img src={p.photo} alt="" className="auth-arrive size-16 shrink-0 rounded-full object-cover sm:size-20" />
        ) : (
          <Initials name={p.name} className="size-16 text-[21px] sm:size-20 sm:text-[26px]" />
        )}
        <div className="min-w-0 flex-1">
          <Slot filled={Boolean(p.name.trim())} blank="h-7 w-44">
            <p className="text-[24px] leading-[1.15] font-medium tracking-[-0.03em] break-words text-ink sm:text-[30px]">{p.name}</p>
          </Slot>
          <Slot filled={Boolean(line)} blank="mt-2.5 h-4 w-56 max-w-full">
            <p className="mt-1 text-[15px] break-words text-ink-2">{line}</p>
          </Slot>
        </div>
      </div>

      {forClients || headline ? (
        <Slot filled={Boolean(headline)} blank="h-6 w-4/5">
          <p className="text-[20px] leading-[1.35] tracking-[-0.015em] text-pretty break-words text-ink">{headline}</p>
        </Slot>
      ) : null}

      {p.claims && p.bio.trim() ? <p className="auth-arrive line-clamp-3 text-[15px] leading-[1.6] whitespace-pre-line text-ink-2">{p.bio.trim()}</p> : null}

      {student ? <p className="text-[15px] font-medium text-ink">{p.internTerm ? `Available ${termLabel(p.internTerm).toLowerCase()}` : "Looking for an internship or a first job"}</p> : null}

      <div>
        <p className="mb-2 text-[13px] text-muted">{student ? "Interested in" : "Practice areas"}</p>
        {p.practiceAreas.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {p.practiceAreas.map((a) => (
              <li key={a} className="auth-arrive rounded-md bg-surface px-2.5 py-1 text-[13px] text-ink-2">
                {practiceLabel(a)}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex gap-1.5">
            <Blank className="h-7 w-20" />
            <Blank className="h-7 w-28" />
            <Blank className="h-7 w-16" />
          </div>
        )}
      </div>

      {done.length > 0 ? (
        <div className="auth-arrive border-t border-line pt-5">
          <p className="mb-2 text-[13px] text-muted">Experience</p>
          <ul className="flex flex-col gap-2.5">
            {done.slice(0, 2).map((e, i) => (
              <li key={i} className="leading-[1.4]">
                <p className="text-[15px] font-medium break-words text-ink">{e.title}</p>
                {e.place || e.years ? <p className="text-[14px] break-words text-ink-2">{[e.place, e.years].filter((x) => x?.trim()).join(", ")}</p> : null}
              </li>
            ))}
          </ul>
          {done.length > 2 ? <p className="mt-2 text-[13px] text-muted">and {done.length - 2} more</p> : null}
        </div>
      ) : null}

      {forClients ? (
        <>
          <dl className="grid grid-cols-2 gap-4 border-t border-line pt-5">
            <Fact label="First consultation" value={consultLine(p.consultFee, p.consultMinutes)} />
            <Fact label="Meets" value={meetList(p.meets)} />
          </dl>
          <p className="flex items-start gap-2 text-[14px] text-ink-2">
            {p.barStates.length > 0 ? <Clock className="mt-0.5 size-4 shrink-0 text-cta" /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted" />}
            {p.barStates.length > 0
              ? `${stateList(p.barStates)} admission given. The mark appears once we've checked it.`
              : p.barAsked
                ? "Bar admission: you can add it later"
                : "Bar admission: coming up"}
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Real authorities, and a rule that is the same in every state. */
const CITES = {
  miranda: { name: "Miranda v. Arizona", bluebook: ", 384 U.S. 436 (1966)", plain: " (1966)" },
  quarles: { name: "New York v. Quarles", bluebook: ", 467 U.S. 649 (1984)", plain: " (1984)" },
  harris: { name: "Harris v. New York", bluebook: ", 401 U.S. 222 (1971)", plain: " (1971)" },
} as const;

/** One question, answered the way they chose. */
export function SampleAnswer({ length, citations, state }: SampleAnswerProps) {
  const cite = (id: keyof typeof CITES) => (
    <span className="font-serif text-ink">
      <em>{CITES[id].name}</em>
      {CITES[id][citations]}
    </span>
  );
  return (
    <div className="flex flex-col gap-5 rounded-2xl bg-white p-6 shadow-[0_24px_60px_-24px_rgb(8_26_90/0.55)] sm:p-8">
      <p className="self-end rounded-xl bg-surface px-4 py-2.5 text-[15px] text-ink">Can police question someone in custody without a warning?</p>
      <div className="flex flex-col gap-3 text-[15.5px] leading-[1.65] text-ink-2">
        <p>
          Generally no. Prosecutors can&rsquo;t use those answers to prove their case unless the person was first warned of their rights and gave them up. {cite("miranda")}.
        </p>
        {length === "standard" ? (
          <div className="auth-arrive flex flex-col gap-3">
            <p>The rule covers questioning once someone is in custody. Two limits matter most:</p>
            <ul className="flex list-disc flex-col gap-2 pl-5">
              <li>Officers may ask first when the public is in immediate danger. {cite("quarles")}.</li>
              <li>If the person testifies, an unwarned statement can be used to challenge what they say. {cite("harris")}.</li>
            </ul>
          </div>
        ) : null}
      </div>
      {state ? <p className="border-t border-line pt-4 text-[13px] text-muted">Your research starts in {state} law</p> : null}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-medium text-ink">
        <Slot filled={Boolean(value)} blank="mt-1.5 h-4 w-24">
          <span>{value}</span>
        </Slot>
      </dd>
    </div>
  );
}

/** What was answered, arriving once when it is first filled in; a quiet bar until then. */
function Slot({ filled, blank, children }: { filled: boolean; blank: string; children: ReactNode }) {
  return filled ? (
    <span key="filled" className="auth-arrive block">
      {children}
    </span>
  ) : (
    <Blank key="blank" className={blank} />
  );
}

const Blank = ({ className }: { className: string }) => <span className={clsx("block rounded-md bg-[#eef1f6]", className)} />;

/** The headline as it stands: theirs once they touch it, the suggestion until then. */
export const headlineOf = (d: { headline: string; headlineTouched: boolean; practiceAreas: readonly PracticeAreaId[] }) => (d.headlineTouched ? d.headline : suggestedHeadline(d.practiceAreas));
