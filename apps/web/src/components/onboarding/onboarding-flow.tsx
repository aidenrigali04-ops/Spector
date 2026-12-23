"use client";

import {
  ANSWER_LENGTHS,
  CITATION_STYLES,
  CONSULT_FEE_MAX,
  CONSULT_LENGTHS,
  HEADLINE_MAX,
  MEETS,
  ONBOARDING_BARS_MAX,
  ONBOARDING_ROLES,
  ONBOARDING_SETUPS,
  PRACTICE_AREAS,
  SCHOOL_MAX,
  SCHOOL_YEARS,
  TEAM_SIZES,
  US_STATES,
  parseBarRows,
  parseOnboarding,
  suggestedFirmName,
  upcomingTerms,
  type BarRow,
  type BarRowErrors,
  type MeetId,
  type OnboardingField,
  type OnboardingRole,
  type OnboardingSetup,
  type PracticeAreaId,
} from "@spector/core";
import { ArrowLeft, Plus } from "lucide-react";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { finishOnboarding, type OnboardingResult } from "@/app/(paper)/(onboarding)/onboarding/actions";
import { canClaim, type SignUpIntent } from "@/lib/sign-up-intent";
import { BarFields } from "@/components/profile/bar-fields";
import { StatesField, ToggleGroup } from "@/components/settings/firm-profile-form";
import { Button, Field, Input, Select } from "@/components/ui";
import { ChoiceCards } from "./choice-cards";
import { headlineOf, LiveDrawer, liveLine, LivePage, LivePanel, SampleAnswer } from "./live-page";

/*
 * S2: onboarding, three short steps between sign-up and the dashboard, beside the person's own page filling in as they
 * answer (live-page.tsx). A lawyer claiming their page (S5) gets their bar admission and what clients ask first in
 * place of how Spector answers, which starts from the usual choice and is changed in Settings. Everything is held here
 * until the last step sends it in one go (finishOnboarding), so Back never loses an answer and nothing is half made. Each step checks only
 * its own fields with the same check the server uses (parseOnboarding); the server checks everything again.
 */

type FormStep = "you" | "practice" | "bar" | "clients" | "answers";
type Step = FormStep | "joining";
const STEPS: FormStep[] = ["you", "practice", "answers"];
const LAWYER_CLAIM_STEPS: FormStep[] = ["you", "practice", "bar", "clients"];
const STEP_FIELDS: Record<FormStep, OnboardingField[]> = {
  you: ["name", "role", "school"],
  practice: ["setup", "firmName", "size", "states", "practiceAreas"],
  bar: ["bars"],
  clients: ["headline", "consultFee"],
  answers: ["answerLength", "citationStyle"],
};
const STEP_TITLES: Record<FormStep, string> = {
  you: "About you",
  practice: "Your practice",
  bar: "Your bar admission",
  clients: "For clients",
  answers: "How Spector answers",
};

interface Draft {
  name: string;
  role: OnboardingRole | null;
  /** A law student's only. */
  school: string;
  schoolYear: string | null;
  internTerm: string | null;
  setup: OnboardingSetup | null;
  firmName: string;
  /** True once the person edits the firm name, so the solo suggestion stops following their name. */
  firmNameTouched: boolean;
  size: string | null;
  states: string[];
  practiceAreas: PracticeAreaId[];
  bars: BarRow[];
  /** A lawyer claiming a page: what clients ask first. The headline follows their practice areas until they edit it. */
  headline: string;
  headlineTouched: boolean;
  consult: Consult | null;
  /** The price as typed, for a paid consultation. */
  consultPrice: string;
  consultMinutes: string;
  meets: MeetId[];
  answerLength: "short" | "standard";
  citationStyle: "bluebook" | "plain";
  jurisdiction: string | null;
}

type Consult = "free" | "paid" | "later";
const CONSULTS = [
  { id: "free", label: "Free" },
  { id: "paid", label: "Paid" },
  { id: "later", label: "Decide later" },
] as const;
/** The price onboarding sends: "0" is free, "" says nothing. */
const feeOf = (d: Pick<Draft, "consult" | "consultPrice">) => (d.consult === "free" ? "0" : d.consult === "paid" ? d.consultPrice : "");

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
function stepErrors(draft: Draft, step: FormStep): Partial<Record<OnboardingField, string>> {
  const r = parseOnboarding({ ...draft, headline: headlineOf(draft), consultFee: feeOf(draft) });
  if (r.ok) return {};
  return Object.fromEntries(Object.entries(r.errors).filter(([k]) => STEP_FIELDS[step].includes(k as OnboardingField)));
}

export function OnboardingFlow({ person, intent, top }: { person: { name: string; email: string }; intent?: SignUpIntent; top?: React.ReactNode }) {
  const [step, setStep] = useState<Step>("you");
  const [draft, setDraft] = useState<Draft>({
    name: person.name,
    // Whoever came to claim a page has already said which.
    role: intent === "intern" ? "student" : intent === "claim" ? "attorney" : null,
    school: "",
    schoolYear: null,
    internTerm: null,
    setup: null,
    firmName: "",
    firmNameTouched: false,
    size: null,
    states: [],
    practiceAreas: [],
    bars: [],
    headline: "",
    headlineTouched: false,
    consult: null,
    consultPrice: "",
    consultMinutes: "30",
    meets: [],
    answerLength: "standard",
    citationStyle: "bluebook",
    jurisdiction: null,
  });
  const [shown, setShown] = useState<Partial<Record<OnboardingField, string>>>({});
  const [barErrors, setBarErrors] = useState<BarRowErrors[]>([]);
  const claims = intent !== undefined && canClaim(draft.role);
  const steps = claims && draft.role === "attorney" ? LAWYER_CLAIM_STEPS : STEPS;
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
      const first = steps.find((s) => STEP_FIELDS[s].some((f) => result.errors?.[f]));
      if (first) setStep(first);
      if (first === "bar") setBarErrors(parseBarRows(draft.bars, new Date()).errors);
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

  const go = (to: FormStep) => {
    // The bar step starts from the states they gave, until something is typed: one row each for a solo lawyer (where
    // they're admitted), one for a firm (where it practices).
    if (to === "bar" && draft.bars.every((b) => !b.barNumber && !b.admittedYear)) {
      const states = draft.setup === "solo" ? draft.states.slice(0, ONBOARDING_BARS_MAX) : draft.states.slice(0, 1);
      setDraft((d) => ({ ...d, bars: states.map((state) => ({ state, barNumber: "", admittedYear: "" })) }));
      setBarErrors([]);
    }
    setStep(to);
  };
  const back = (from: FormStep) => go(steps[steps.indexOf(from) - 1]!);

  const setBar = (i: number, row: BarRow) => {
    setDraft((d) => ({ ...d, bars: d.bars.map((b, at) => (at === i ? row : b)) }));
    setBarErrors((e) => e.map((x, at) => (at === i ? {} : x)));
  };
  const finishBar = (later: boolean) => {
    if (later) {
      setDraft((d) => ({ ...d, bars: [] }));
      setBarErrors([]);
      return setStep("clients");
    }
    const checked = parseBarRows(draft.bars, new Date(), true);
    setBarErrors(checked.errors);
    if (checked.ok) setStep("clients");
  };

  const next = (from: FormStep) => {
    if (from === "practice" && draft.setup === "joining") return setStep("joining");
    const errors = stepErrors(draft, from);
    setShown(errors);
    if (Object.keys(errors).length > 0) return;
    go(steps[steps.indexOf(from) + 1]!);
  };

  const index = step === "joining" ? 1 : steps.indexOf(step);
  const firstName = draft.name.split(" ")[0] || person.name.split(" ")[0] || "";

  const fee = feeOf(draft);
  const page = {
    name: draft.name,
    role: draft.role,
    title: ONBOARDING_ROLES.find((x) => x.id === draft.role)?.title ?? null,
    // Someone whose firm is already here is added by it: nothing here names it.
    firmName: draft.setup === "joining" ? "" : draft.firmName,
    school: draft.school,
    schoolYear: draft.schoolYear,
    internTerm: draft.internTerm,
    practiceAreas: draft.practiceAreas,
    claims,
    barStates: draft.bars.filter((b) => b.state && b.barNumber.trim()).map((b) => b.state),
    barAsked: step === "clients",
    headline: headlineOf(draft),
    consultFee: fee === "" ? null : Number(fee),
    consultMinutes: Number(draft.consultMinutes) || null,
    meets: draft.meets,
  };
  const answering = step === "answers";
  const caption = answering ? "How an answer will read" : claims ? "Your page, as you answer" : "Your profile, as you answer";
  const live = answering ? (
    <SampleAnswer length={draft.answerLength} citations={draft.citationStyle} state={STATE_NAME.get(draft.jurisdiction ?? draft.states[0] ?? "") ?? null} />
  ) : (
    <LivePage {...page} />
  );
  const last = claims ? "Continue to my profile" : "Open my workspace";

  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-w-0 flex-col px-5 pt-7 sm:px-10">
      {top}
      <main className="mx-auto flex w-full max-w-[31rem] flex-1 flex-col gap-8 pt-10 pb-10 lg:pt-14">
      {step !== "joining" ? <Progress index={index} total={steps.length} title={STEP_TITLES[step]} /> : null}

      {step === "you" ? (
        <StepFrame
          headingRef={heading}
          title={firstName ? `Welcome to Spector, ${firstName}.` : "Welcome to Spector."}
          lead={
            claims
              ? "Answer a few questions and your page fills in. Nothing is public until you publish it."
              : "Three quick questions and your workspace is ready. You can change any of this later in Settings."
          }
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
          {student && draft.setup === "solo" ? (
            <Field label="When could you start?" optional>
              {(ids) => (
                <Select
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={draft.internTerm ?? "any"}
                  onValueChange={(v) => change("internTerm", v === "any" ? null : v)}
                  options={[{ value: "any", label: "Any time" }, ...upcomingTerms(new Date()).map((t) => ({ value: t.id, label: t.label }))]}
                  className="max-w-xs"
                />
              )}
            </Field>
          ) : null}
          <StepButtons onBack={() => setStep("you")} onNext={() => next("practice")} />
        </StepFrame>
      ) : null}

      {step === "bar" ? (
        <StepFrame
          headingRef={heading}
          title="Where are you admitted?"
          lead="We check your admission against the state bar's records, and then your page can join the directory. Your bar number is never shown."
        >
          <div className="flex flex-col divide-y divide-line">
            {draft.bars.map((row, i) => (
              <fieldset key={i} className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
                <legend className="sr-only">{`Admission ${i + 1}`}</legend>
                <BarFields value={row} errors={barErrors[i] ?? {}} onChange={(r) => setBar(i, r)} />
                {draft.bars.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    aria-label={`Remove admission ${i + 1}`}
                    onClick={() => {
                      setDraft((d) => ({ ...d, bars: d.bars.filter((_, at) => at !== i) }));
                      setBarErrors((e) => e.filter((_, at) => at !== i));
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </fieldset>
            ))}
          </div>
          {draft.bars.length < ONBOARDING_BARS_MAX ? (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() => setDraft((d) => ({ ...d, bars: [...d.bars, { state: "", barNumber: "", admittedYear: "" }] }))}
            >
              <Plus aria-hidden className="size-4" />
              Add another state
            </Button>
          ) : null}
          <p className="text-sm text-muted">
            {"We look you up as "}
            <span className="font-medium text-ink">{draft.name}</span>
            {", so use the name on your license."}
          </p>
          <StepButtons onBack={() => back("bar")} onNext={() => finishBar(false)} onSkip={() => finishBar(true)} />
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

      {step === "clients" ? (
        <form
          action={action}
          onSubmit={(e) => {
            if (draft.consult !== "paid" || draft.consultPrice) return;
            e.preventDefault();
            setShown((s) => ({ ...s, consultFee: "Add a price, or choose Decide later" }));
          }}
        >
          <StepFrame headingRef={heading} title="What do clients ask first?" lead="Say it once here and your page answers for you. You can leave any of it blank and change it later.">
            <Field label="What you do, in one line" error={shown.headline} hint={`We started this from your practice areas. Make it yours, up to ${HEADLINE_MAX} characters.`} optional>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={headlineOf(draft)}
                  maxLength={HEADLINE_MAX}
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, headline: e.target.value, headlineTouched: true }));
                    setShown((s) => without(s, "headline"));
                  }}
                />
              )}
            </Field>
            <ChoiceCards
              label="First consultation"
              value={draft.consult}
              onChange={(v) => {
                change("consult", v);
                setShown((s) => without(s, "consultFee"));
              }}
              options={CONSULTS}
              columns={3}
            />
            {draft.consult === "free" || draft.consult === "paid" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {draft.consult === "paid" ? (
                  <Field label="Price in dollars" error={shown.consultFee}>
                    {(ids) => (
                      <Input
                        id={ids.id}
                        aria-describedby={ids.describedBy}
                        invalid={ids.invalid}
                        inputMode="numeric"
                        value={draft.consultPrice}
                        placeholder="150"
                        onChange={(e) => {
                          const typed = e.target.value.replace(/\D/g, "").replace(/^0+/, "");
                          setDraft((d) => ({ ...d, consultPrice: Number(typed) > CONSULT_FEE_MAX ? d.consultPrice : typed }));
                          setShown((s) => without(s, "consultFee"));
                        }}
                      />
                    )}
                  </Field>
                ) : null}
                <Field label="Length">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      value={draft.consultMinutes}
                      onValueChange={(v) => change("consultMinutes", v)}
                      options={CONSULT_LENGTHS.map((m) => ({ value: String(m), label: `${m} minutes` }))}
                    />
                  )}
                </Field>
              </div>
            ) : null}
            <ToggleGroup
              label="How you meet clients"
              options={MEETS}
              value={draft.meets}
              groupRef={() => {}}
              onToggle={(id) => change("meets", MEETS.map((m) => m.id).filter((m) => (m === id ? !draft.meets.includes(m) : draft.meets.includes(m))))}
            />
            <Hidden draft={draft} timezone={timezone} intent={intent} />
            <FinishButtons failed={result.failed} pending={pending} onBack={() => back("clients")} label={last} />
          </StepFrame>
        </form>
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

            <Hidden draft={draft} timezone={timezone} intent={intent} />
            <FinishButtons failed={result.failed} pending={pending} onBack={() => back("answers")} label={last} />
          </StepFrame>
        </form>
      ) : null}
      </main>
      <LiveDrawer caption={answering ? "How an answer will read" : claims ? "Your page so far" : "Your profile so far"} name={draft.name} line={answering ? "" : liveLine(page)}>
        {live}
      </LiveDrawer>
      </div>
      <LivePanel
        caption={caption}
        note={
          answering
            ? "An example. Every answer in Spector shows its sources."
            : claims
              ? "Nothing is public until you publish it."
              : draft.setup === "firm"
                ? "Only people in your firm see this."
                : "Only you see this for now."
        }
      >
        {live}
      </LivePanel>
    </div>
  );
}

/** The last step's buttons, and what went wrong if it did. */
function FinishButtons({ failed, pending, onBack, label }: { failed?: string; pending: boolean; onBack: () => void; label: string }) {
  return (
    <>
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {failed}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="button" variant="ghost" size="lg" onClick={onBack} disabled={pending}>
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Button>
        <Button type="submit" variant="primary" size="lg" disabled={pending} className="px-5">
          {pending ? "Setting up your workspace…" : label}
        </Button>
      </div>
    </>
  );
}

/** Every answer as form fields, for the one submit at the end. */
function Hidden({ draft, timezone, intent }: { draft: Draft; timezone: string; intent: SignUpIntent }) {
  // Only a page being claimed says anything to clients: nothing is written for anyone else.
  const forClients = intent !== undefined && draft.role === "attorney";
  return (
    <>
      {intent ? <input type="hidden" name="intent" value={intent} /> : null}
      {forClients ? (
        <>
          <input type="hidden" name="headline" value={headlineOf(draft)} />
          <input type="hidden" name="consultFee" value={feeOf(draft)} />
          <input type="hidden" name="consultMinutes" value={draft.consultMinutes} />
          {draft.meets.map((m) => (
            <input key={m} type="hidden" name="meets" value={m} />
          ))}
        </>
      ) : null}
      {draft.role === "student" ? <input type="hidden" name="internTerm" value={draft.internTerm ?? ""} /> : null}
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
      {draft.role === "attorney"
        ? draft.bars.map((b, i) => (
            <span key={i} hidden>
              <input type="hidden" name="barState" value={b.state} />
              <input type="hidden" name="barNumber" value={b.barNumber} />
              <input type="hidden" name="barYear" value={b.admittedYear} />
            </span>
          ))
        : null}
      <input type="hidden" name="answerLength" value={draft.answerLength} />
      <input type="hidden" name="citationStyle" value={draft.citationStyle} />
      <input type="hidden" name="jurisdiction" value={draft.jurisdiction ?? ""} />
      <input type="hidden" name="timezone" value={timezone} />
    </>
  );
}

function Progress({ index, total, title }: { index: number; total: number; title: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-muted">
        {`Step ${index + 1} of ${total}`}
        <span aria-hidden> · </span>
        <span className="text-ink">{title}</span>
      </p>
      <div aria-hidden className="grid auto-cols-fr grid-flow-col gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i <= index ? "h-1 rounded-full bg-cta" : "h-1 rounded-full bg-line"} />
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
        <h1 id="onboarding-step" ref={headingRef} tabIndex={-1} className="text-[28px] leading-[1.1] font-semibold tracking-[-0.03em] text-balance text-ink outline-none sm:text-[32px]">
          {title}
        </h1>
        <p className="text-base text-ink-2">{lead}</p>
      </div>
      {children}
    </section>
  );
}

function StepButtons({ onBack, onNext, onSkip }: { onBack?: () => void; onNext: () => void; onSkip?: () => void }) {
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
      <div className="flex items-center gap-2">
        {onSkip ? (
          <Button type="button" variant="ghost" size="lg" onClick={onSkip}>
            Add it later
          </Button>
        ) : null}
        <Button type="button" variant="primary" size="lg" onClick={onNext} className="px-5">
          Continue
        </Button>
      </div>
    </div>
  );
}
