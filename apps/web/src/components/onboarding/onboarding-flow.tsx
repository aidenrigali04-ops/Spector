"use client";

import {
  ANSWER_LENGTHS,
  CITATION_STYLES,
  ONBOARDING_ROLES,
  ONBOARDING_SETUPS,
  PRACTICE_AREAS,
  SCHOOL_MAX,
  SCHOOL_YEARS,
  TEAM_SIZES,
  US_STATES,
  parseOnboarding,
  suggestedFirmName,
  type OnboardingField,
  type OnboardingRole,
  type OnboardingSetup,
  type PracticeAreaId,
} from "@spector/core";
import { ArrowLeft } from "lucide-react";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { finishOnboarding, type OnboardingResult } from "@/app/(paper)/(onboarding)/onboarding/actions";
import type { SignUpIntent } from "@/lib/sign-up";
import { StatesField, ToggleGroup } from "@/components/settings/firm-profile-form";
import { Button, Field, Input, Select } from "@/components/ui";
import { ChoiceCards } from "./choice-cards";

/*
 * S2: onboarding, three short steps between sign-up and the dashboard. Everything is held here until the last step
 * sends it in one go (finishOnboarding), so Back never loses an answer and nothing is half made. Each step checks only
 * its own fields with the same check the server uses (parseOnboarding); the server checks everything again.
 */

type Step = "you" | "practice" | "answers" | "joining";
const STEPS: Step[] = ["you", "practice", "answers"];
const STEP_FIELDS: Record<Exclude<Step, "joining">, OnboardingField[]> = {
  you: ["name", "role", "school"],
  practice: ["setup", "firmName", "size", "states", "practiceAreas"],
  answers: ["answerLength", "citationStyle"],
};
const STEP_TITLES: Record<Exclude<Step, "joining">, string> = {
  you: "About you",
  practice: "Your practice",
  answers: "How Spector answers",
};

interface Draft {
  name: string;
  role: OnboardingRole | null;
  /** A law student's only. */
  school: string;
  schoolYear: string | null;
  setup: OnboardingSetup | null;
  firmName: string;
  /** True once the person edits the firm name, so the solo suggestion stops following their name. */
  firmNameTouched: boolean;
  size: string | null;
  states: string[];
  practiceAreas: PracticeAreaId[];
  answerLength: "short" | "standard";
  citationStyle: "bluebook" | "plain";
  jurisdiction: string | null;
}

const PRACTICE_IDS = PRACTICE_AREAS.map((p) => p.id);
/** A student's workspace is their own, or their firm adds them. */
const STUDENT_SETUPS = ONBOARDING_SETUPS.filter((s) => s.id !== "firm").map((s) => (s.id === "solo" ? { ...s, hint: "A workspace of your own." } : s));
const STATE_NAME = new Map(US_STATES.map((s) => [s.code, s.name]));
const noSubscribe = () => () => {};

/** The shown problems without the ones for `keys` (an answer that changed). */
function without(shown: Partial<Record<OnboardingField, string>>, ...keys: OnboardingField[]) {
  const rest = { ...shown };
  for (const k of keys) delete rest[k];
  return rest;
}

/** The step's own problems, from the shared check. */
function stepErrors(draft: Draft, step: Exclude<Step, "joining">): Partial<Record<OnboardingField, string>> {
  const r = parseOnboarding(draft);
  if (r.ok) return {};
  return Object.fromEntries(Object.entries(r.errors).filter(([k]) => STEP_FIELDS[step].includes(k as OnboardingField)));
}

export function OnboardingFlow({ person, intent }: { person: { name: string; email: string }; intent?: SignUpIntent }) {
  const [step, setStep] = useState<Step>("you");
  const [draft, setDraft] = useState<Draft>({
    name: person.name,
    // Whoever came to claim a page has already said which.
    role: intent === "intern" ? "student" : intent === "claim" ? "attorney" : null,
    school: "",
    schoolYear: null,
    setup: null,
    firmName: "",
    firmNameTouched: false,
    size: null,
    states: [],
    practiceAreas: [],
    answerLength: "standard",
    citationStyle: "bluebook",
    jurisdiction: null,
  });
  const [shown, setShown] = useState<Partial<Record<OnboardingField, string>>>({});
  const [result, action, pending] = useActionState<OnboardingResult, FormData>(finishOnboarding, {});
  // The browser's time zone, for the firm's calendar: known only in the browser, so the server draws an empty field.
  const timezone = useSyncExternalStore(noSubscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "");
  const heading = useRef<HTMLHeadingElement>(null);

  // A server answer with problems goes back to the first step that has one.
  const [seenResult, setSeenResult] = useState(result);
  if (seenResult !== result) {
    setSeenResult(result);
    if (result.errors) {
      setShown(result.errors);
      const first = STEPS.find((s) => s !== "joining" && STEP_FIELDS[s as Exclude<Step, "joining">].some((f) => result.errors?.[f]));
      if (first) setStep(first);
    }
  }

  // Each new step is announced by moving focus to its heading.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const change = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setShown((s) => (key in s ? without(s, key as OnboardingField) : s));
  };

  const chooseRole = (role: OnboardingRole) => {
    setDraft((d) => {
      // "My firm" isn't a student's to make.
      const setup = role === "student" && d.setup === "firm" ? null : d.setup;
      return { ...d, role, setup, firmName: d.firmNameTouched || !setup ? d.firmName : suggestedFirmName(d.name, setup, role) };
    });
    setShown((s) => without(s, "role", "school"));
  };
  const student = draft.role === "student";

  const chooseSetup = (setup: OnboardingSetup) => {
    setDraft((d) => ({
      ...d,
      setup,
      firmName: d.firmNameTouched ? d.firmName : suggestedFirmName(d.name, setup, d.role),
    }));
    setShown((s) => without(s, "setup", "firmName", "size"));
  };

  const next = (from: Exclude<Step, "joining">) => {
    if (from === "practice" && draft.setup === "joining") return setStep("joining");
    const errors = stepErrors(draft, from);
    setShown(errors);
    if (Object.keys(errors).length > 0) return;
    setStep(STEPS[STEPS.indexOf(from) + 1]!);
  };

  const index = step === "joining" ? 1 : STEPS.indexOf(step);
  const firstName = draft.name.split(" ")[0] || person.name.split(" ")[0] || "";

  return (
    <div className="flex flex-col gap-8">
      {step !== "joining" ? <Progress index={index} title={STEP_TITLES[step]} /> : null}

      {step === "you" ? (
        <StepFrame
          headingRef={heading}
          title={firstName ? `Welcome to Spector, ${firstName}.` : "Welcome to Spector."}
          lead="Three quick questions and your workspace is ready. You can change any of this later in Settings."
        >
          <Field label="Your name" error={shown.name} hint="How your firm and your clients will see you.">
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={draft.name}
                autoComplete="name"
                maxLength={120}
                onChange={(e) => change("name", e.target.value)}
              />
            )}
          </Field>
          <ChoiceCards
            label="What do you do?"
            value={draft.role}
            onChange={chooseRole}
            options={ONBOARDING_ROLES}
            columns={2}
            error={shown.role}
            errorId="onboarding-role-error"
          />
          {student ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="School" error={shown.school}>
                {(ids) => (
                  <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={draft.school} maxLength={SCHOOL_MAX} onChange={(e) => change("school", e.target.value)} />
                )}
              </Field>
              <Field label="Year" optional>
                {(ids) => (
                  <Select
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    value={draft.schoolYear ?? "none"}
                    onValueChange={(v) => change("schoolYear", v === "none" ? null : v)}
                    options={[{ value: "none", label: "Choose" }, ...SCHOOL_YEARS.map((y) => ({ value: y.id, label: y.label }))]}
                  />
                )}
              </Field>
            </div>
          ) : null}
          <StepButtons onNext={() => next("you")} />
        </StepFrame>
      ) : null}

      {step === "practice" ? (
        <StepFrame headingRef={heading} title={student ? "Tell us what you're looking for" : "Tell us about your practice"} lead={student ? "This sets up your workspace and starts your profile." : "Spector uses this to set up your workspace and your research."}>
          <ChoiceCards
            label="Who is this workspace for?"
            value={draft.setup}
            onChange={chooseSetup}
            options={student ? STUDENT_SETUPS : ONBOARDING_SETUPS}
            error={shown.setup}
            errorId="onboarding-setup-error"
          />
          {draft.setup === "solo" || draft.setup === "firm" ? (
            <>
              {student ? null : <Field
                label={draft.setup === "solo" ? "Practice name" : "Firm name"}
                error={shown.firmName}
                hint={draft.setup === "solo" ? "As it appears on your letterhead. You can change it later." : undefined}
              >
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    value={draft.firmName}
                    autoComplete="organization"
                    maxLength={200}
                    onChange={(e) => {
                      setDraft((d) => ({ ...d, firmName: e.target.value, firmNameTouched: true }));
                      setShown((s) => without(s, "firmName"));
                    }}
                  />
                )}
              </Field>}
              {draft.setup === "firm" ? (
                <ChoiceCards
                  label="How many people work there?"
                  value={draft.size}
                  onChange={(v) => change("size", v)}
                  options={TEAM_SIZES}
                  columns={2}
                  error={shown.size}
                  errorId="onboarding-size-error"
                />
              ) : null}
              <StatesField
                hint={student ? "Where you study or want to work." : draft.setup === "solo" ? "Where you're admitted to practice." : undefined}
                value={draft.states}
                error={shown.states}
                inputRef={() => {}}
                onChange={(codes) => {
                  setDraft((d) => ({ ...d, states: codes, jurisdiction: d.jurisdiction && codes.includes(d.jurisdiction) ? d.jurisdiction : null }));
                  setShown((s) => without(s, "states"));
                }}
              />
              <ToggleGroup
                label={student ? "Areas you're interested in" : "Practice areas"}
                options={PRACTICE_AREAS}
                value={draft.practiceAreas}
                error={shown.practiceAreas}
                groupRef={() => {}}
                onToggle={(id) =>
                  change(
                    "practiceAreas",
                    draft.practiceAreas.includes(id)
                      ? draft.practiceAreas.filter((p) => p !== id)
                      : PRACTICE_IDS.filter((p) => p === id || draft.practiceAreas.includes(p)),
                  )
                }
              />
            </>
          ) : null}
          <StepButtons onBack={() => setStep("you")} onNext={() => next("practice")} />
        </StepFrame>
      ) : null}

      {step === "joining" ? (
        <StepFrame
          headingRef={heading}
          title="Ask your firm to add you"
          lead={
            <>
              {"Your firm's owner or an admin adds you from Settings → Team, using "}
              <span className="font-medium text-ink">{person.email}</span>
              {". You'll get an email, and your firm's workspace is there when you sign in."}
            </>
          }
        >
          <p className="text-sm text-muted">Use a different email at work? Sign out, then create your account with that one.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" size="lg" onClick={() => setStep("practice")}>
              <ArrowLeft aria-hidden className="size-4" />
              Back
            </Button>
          </div>
        </StepFrame>
      ) : null}

      {step === "answers" ? (
        <form action={action}>
          <StepFrame headingRef={heading} title="How should Spector answer?" lead="Every answer still shows its sources. This only sets how much you read first.">
            <ChoiceCards
              label="Answer length"
              value={draft.answerLength}
              onChange={(v) => change("answerLength", v)}
              options={ANSWER_LENGTHS}
              columns={2}
              error={shown.answerLength}
              errorId="onboarding-length-error"
            />
            <ChoiceCards
              label="Citations"
              value={draft.citationStyle}
              onChange={(v) => change("citationStyle", v)}
              options={CITATION_STYLES.map((c) => ({ ...c, hint: <span className="font-serif italic">{c.hint}</span> }))}
              columns={2}
              error={shown.citationStyle}
              errorId="onboarding-citation-error"
            />
            {draft.states.length > 1 ? (
              <Field label="Research starts in" hint="The law Spector looks at first when a question doesn't name a state.">
                {(ids) => (
                  <Select
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    value={draft.jurisdiction ?? draft.states[0]}
                    onValueChange={(v) => change("jurisdiction", v)}
                    options={draft.states.map((code) => ({ value: code, label: STATE_NAME.get(code) ?? code }))}
                    className="max-w-xs"
                  />
                )}
              </Field>
            ) : draft.states[0] ? (
              <p className="text-sm text-muted">
                {"Research starts in "}
                <span className="text-ink">{STATE_NAME.get(draft.states[0])}</span>
                {" law when a question doesn't name a state."}
              </p>
            ) : null}

            <Hidden draft={draft} timezone={timezone} />
            {intent ? <input type="hidden" name="intent" value={intent} /> : null}
            {result.failed ? (
              <p role="alert" className="text-sm text-danger">
                {result.failed}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button type="button" variant="ghost" size="lg" onClick={() => setStep("practice")} disabled={pending}>
                <ArrowLeft aria-hidden className="size-4" />
                Back
              </Button>
              <Button type="submit" variant="primary" size="lg" disabled={pending} className="px-5">
                {pending ? "Setting up your workspace…" : intent ? "Continue to my profile" : "Open my workspace"}
              </Button>
            </div>
          </StepFrame>
        </form>
      ) : null}
    </div>
  );
}

/** Every answer as form fields, for the one submit at the end. */
function Hidden({ draft, timezone }: { draft: Draft; timezone: string }) {
  return (
    <>
      <input type="hidden" name="name" value={draft.name} />
      <input type="hidden" name="role" value={draft.role ?? ""} />
      <input type="hidden" name="school" value={draft.school} />
      <input type="hidden" name="schoolYear" value={draft.schoolYear ?? ""} />
      <input type="hidden" name="setup" value={draft.setup ?? ""} />
      <input type="hidden" name="firmName" value={draft.firmName} />
      <input type="hidden" name="size" value={draft.size ?? ""} />
      {draft.states.map((s) => (
        <input key={s} type="hidden" name="states" value={s} />
      ))}
      {draft.practiceAreas.map((p) => (
        <input key={p} type="hidden" name="practiceAreas" value={p} />
      ))}
      <input type="hidden" name="answerLength" value={draft.answerLength} />
      <input type="hidden" name="citationStyle" value={draft.citationStyle} />
      <input type="hidden" name="jurisdiction" value={draft.jurisdiction ?? ""} />
      <input type="hidden" name="timezone" value={timezone} />
    </>
  );
}

function Progress({ index, title }: { index: number; title: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-muted">
        {`Step ${index + 1} of ${STEPS.length}`}
        <span aria-hidden> · </span>
        <span className="text-ink">{title}</span>
      </p>
      <div aria-hidden className="grid grid-cols-3 gap-1.5">
        {STEPS.map((s, i) => (
          <span key={s} className={i <= index ? "h-1 rounded-full bg-cta" : "h-1 rounded-full bg-line"} />
        ))}
      </div>
    </div>
  );
}

function StepFrame({
  headingRef,
  title,
  lead,
  children,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  title: string;
  lead: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby="onboarding-step" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 id="onboarding-step" ref={headingRef} tabIndex={-1} className="text-2xl font-medium tracking-tight text-balance text-ink outline-none">
          {title}
        </h1>
        <p className="text-sm text-muted">{lead}</p>
      </div>
      {children}
    </section>
  );
}

function StepButtons({ onBack, onNext }: { onBack?: () => void; onNext: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
      {onBack ? (
        <Button type="button" variant="ghost" size="lg" onClick={onBack}>
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Button>
      ) : (
        <span />
      )}
      <Button type="button" variant="primary" size="lg" onClick={onNext} className="px-5">
        Continue
      </Button>
    </div>
  );
}
