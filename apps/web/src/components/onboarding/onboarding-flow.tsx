"use client";

import {
  ANSWER_LENGTHS,
  BIO_MAX,
  CITATION_STYLES,
  CONSULT_FEE_MAX,
  CONSULT_LENGTHS,
  EMPTY_MEMBER_PROFILE,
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
  adNotes,
  adStates,
  parseBarRows,
  parseOnboarding,
  suggestedFirmName,
  upcomingTerms,
  type AdField,
  type BarRow,
  type BarRowErrors,
  type Certification,
  type Experience,
  type MeetId,
  type MemberProfile,
  type OnboardingField,
  type OnboardingRole,
  type OnboardingSetup,
  type PracticeAreaId,
} from "@spector/core";
import { ArrowLeft, Camera, Plus } from "lucide-react";
import { useActionState, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { finishOnboarding, type OnboardingResult } from "@/app/(paper)/(onboarding)/onboarding/actions";
import { canClaim, type SignUpIntent } from "@/lib/sign-up-intent";
import { AdNotes, goTo, useAdNotes } from "@/components/profile/ad-notes";
import { BarFields } from "@/components/profile/bar-fields";
import { CertificationFields, NEW_CERTIFICATION } from "@/components/profile/certification-fields";
import { ExperienceFields } from "@/components/profile/experience-fields";
import { PhotoProblem, squarePhoto } from "@/components/profile/square-photo";
import { TRIAL_DAYS } from "@/components/site/links";
import { StatesField, ToggleGroup } from "@/components/settings/firm-profile-form";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { ChoiceCards } from "./choice-cards";
import { headlineOf, LiveDrawer, liveLine, LivePage, LivePanel, SampleAnswer } from "./live-page";

/*
 * Onboarding (S2, S13), between sign-up and what the person came for, beside their own page filling in as they answer
 * (live-page.tsx). Someone starting a trial answers three steps and lands on the dashboard. Someone who came for a
 * public page is asked only what goes on it, and the last button publishes it: a lawyer in five light steps, a law
 * student in three. What they aren't asked (whose workspace, how Spector answers) starts from the usual choice and is
 * changed in Settings. Everything is held here
 * until the last step sends it in one go (finishOnboarding), so Back never loses an answer and nothing is half made. Each step checks only
 * its own fields with the same check the server uses (parseOnboarding); the server checks everything again.
 */

type FormStep = "you" | "practice" | "bar" | "work" | "clients" | "answers";
type Step = FormStep | "joining";
const STEPS: FormStep[] = ["you", "practice", "answers"];
const LAWYER_PAGE_STEPS: FormStep[] = ["you", "practice", "bar", "work", "clients"];
const STUDENT_PAGE_STEPS: FormStep[] = ["you", "practice", "work"];
/** Making a page asks for the firm's name with the person's own. */
const fieldsOf = (step: FormStep, page: boolean): OnboardingField[] =>
  ({
    you: page ? ["name", "role", "school", "firmName"] : ["name", "role", "school"],
    practice: page ? ["states", "practiceAreas"] : ["setup", "firmName", "size", "states", "practiceAreas"],
    bar: ["bars"],
    work: ["headline", "bio", "experience", "certifications", "skills"],
    clients: ["consultFee"],
    answers: ["answerLength", "citationStyle"],
  } satisfies Record<FormStep, OnboardingField[]>)[step];
const STEP_TITLES: Record<FormStep, string> = {
  you: "About you",
  practice: "Your practice",
  bar: "Your bar admission",
  work: "Your work",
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
  bio: string;
  experience: Experience[];
  /** Who certified a lawyer: asked only when what they write says someone did. */
  certifications: Certification[];
  /** As typed, for a student. */
  skills: string;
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
function stepErrors(draft: Draft, step: FormStep, page: boolean): Partial<Record<OnboardingField, string>> {
  const r = parseOnboarding({ ...draft, headline: headlineFor(draft), consultFee: feeOf(draft) });
  if (r.ok) return {};
  return Object.fromEntries(Object.entries(r.errors).filter(([k]) => fieldsOf(step, page).includes(k as OnboardingField)));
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
    bio: "",
    experience: [],
    certifications: [],
    skills: "",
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
  const student = draft.role === "student";
  const steps = !claims ? STEPS : student ? STUDENT_PAGE_STEPS : LAWYER_PAGE_STEPS;
  // Someone making a page isn't asked whose workspace it is: it's their own, and a student's is named for them.
  const answers: Draft = !claims ? draft : { ...draft, setup: "solo", size: null, firmName: student ? suggestedFirmName(draft.name, "solo", "student") : draft.firmName };
  // They said which when they came; the choice is there if that was wrong.
  const [asksRole, setAsksRole] = useState(intent === undefined);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [result, action, pending] = useActionState<OnboardingResult, FormData>(finishOnboarding, {});
  const finish = (form: FormData) => {
    if (claims && photo) form.set("photo", new File([photo.blob], "photo.jpg", { type: "image/jpeg" }));
    action(form);
  };
  // The browser's time zone, for the firm's calendar: known only in the browser, so the server draws an empty field.
  const timezone = useSyncExternalStore(noSubscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "");
  const heading = useRef<HTMLHeadingElement>(null);
  const main = useRef<HTMLElement>(null);
  // Counts the times Continue found something missing: each one moves the focus to it.
  const [stopped, setStopped] = useState(0);

  // A server answer with problems goes back to the first step that has one.
  const [seenResult, setSeenResult] = useState(result);
  if (seenResult !== result) {
    setSeenResult(result);
    if (result.errors) {
      setShown(result.errors);
      setStopped((n) => n + 1);
      const first = steps.find((s) => fieldsOf(s, claims).some((f) => result.errors?.[f]));
      if (first) setStep(first);
      if (first === "bar") setBarErrors(parseBarRows(draft.bars, new Date()).errors);
    }
  }

  // Each new step is announced by moving focus to its heading.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  useEffect(() => {
    if (stopped > 0) main.current?.querySelector<HTMLElement>(FIRST_PROBLEM)?.focus();
  }, [stopped]);

  const change = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    // Changing the words can settle who has to be named, too.
    setShown((s) => without(s, key as OnboardingField, ...(key === "bio" || key === "experience" ? (["certifications"] as const) : [])));
  };

  // A lawyer's page is an advertisement: what their states' rules say about it shows under the words (S7).
  const lawyerPage = claims && !student;
  const suggested = headlineFor(draft);
  const { bio, experience, certifications } = draft;
  const advert = useMemo<MemberProfile>(
    () => ({ ...EMPTY_MEMBER_PROFILE, practicingLawyer: lawyerPage, headline: suggested, bio, experience, certifications }),
    [lawyerPage, suggested, bio, experience, certifications],
  );
  const rules = useMemo(() => adStates([...draft.states.map((state) => ({ state })), ...draft.bars.filter((b) => b.state && b.barNumber.trim())]), [draft.states, draft.bars]);
  const notes = useAdNotes(advert, rules);
  const notesOn = (field: AdField) => (lawyerPage ? notes.filter((n) => n.field === field) : []);
  const [naming, setNaming] = useState(false);
  /** Asks who certified them, right under what they wrote. */
  const certify = () => {
    setNaming(true);
    if (certifications.length === 0) setDraft((d) => ({ ...d, certifications: [NEW_CERTIFICATION] }));
    goTo('[data-ad="certifications"] input');
  };

  const writeHeadline = (headline: string) => {
    setDraft((d) => ({ ...d, headline, headlineTouched: true }));
    setShown((s) => without(s, "headline", "certifications"));
  };

  const chooseRole = (role: OnboardingRole) => {
    setDraft((d) => {
      // "My firm" isn't a student's to make.
      const setup = role === "student" && d.setup === "firm" ? null : d.setup;
      return { ...d, role, setup, firmName: d.firmNameTouched || !setup ? d.firmName : suggestedFirmName(d.name, setup, role) };
    });
    setShown((s) => without(s, "role", "school"));
  };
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
      const states = answers.setup === "solo" ? draft.states.slice(0, ONBOARDING_BARS_MAX) : draft.states.slice(0, 1);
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
      return setStep("work");
    }
    const checked = parseBarRows(draft.bars, new Date(), true);
    setBarErrors(checked.errors);
    if (checked.ok) setStep("work");
    else setStopped((n) => n + 1);
  };

  /** Whether the step's own answers pass, showing what doesn't. */
  const complete = (from: FormStep): boolean => {
    const errors = stepErrors(answers, from, claims);
    // A page that says "certified" with nobody named can't go out, so it's asked here, where the words are.
    if (from === "work" && lawyerPage && !errors.certifications && adNotes(advert, rules).some((n) => n.must)) {
      errors.certifications = "Say who certified you, or take that word out of your page";
      setNaming(true);
      if (certifications.length === 0) setDraft((d) => ({ ...d, certifications: [NEW_CERTIFICATION] }));
    }
    setShown(errors);
    if (Object.keys(errors).length === 0) return true;
    setStopped((n) => n + 1);
    return false;
  };
  const next = (from: FormStep) => {
    if (from === "practice" && draft.setup === "joining") return setStep("joining");
    if (complete(from)) go(steps[steps.indexOf(from) + 1]!);
  };
  /** A step's form: Enter does what its Continue button does. */
  const continues = (onNext: () => void): StepForm => ({
    noValidate: true,
    onSubmit: (e) => {
      e.preventDefault();
      onNext();
    },
  });

  const index = step === "joining" ? 0 : steps.indexOf(step);
  const firstName = draft.name.split(" ")[0] || person.name.split(" ")[0] || "";

  const fee = feeOf(draft);
  const page = {
    name: draft.name,
    role: draft.role,
    title: ONBOARDING_ROLES.find((x) => x.id === draft.role)?.title ?? null,
    // Someone whose firm is already here is added by it: nothing here names it.
    firmName: draft.setup === "joining" ? "" : answers.firmName,
    photo: photo?.url ?? null,
    school: draft.school,
    schoolYear: draft.schoolYear,
    internTerm: draft.internTerm,
    practiceAreas: draft.practiceAreas,
    claims,
    barStates: draft.bars.filter((b) => b.state && b.barNumber.trim()).map((b) => b.state),
    barAsked: step === "work" || step === "clients",
    headline: headlineFor(draft),
    bio: draft.bio,
    experience: draft.experience,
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

  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-w-0 flex-col px-5 pt-7 sm:px-10">
      {top}
      <main ref={main} className="mx-auto flex w-full max-w-[31rem] flex-1 flex-col gap-8 pt-10 pb-10 lg:pt-14">
      {step !== "joining" ? <Progress index={index} total={steps.length} title={claims && student && step === "practice" ? "Your interests" : STEP_TITLES[step]} /> : null}

      {step === "you" ? (
        <StepFrame
          form={continues(() => next("you"))}
          headingRef={heading}
          title={firstName ? `Welcome to Spector, ${firstName}.` : "Welcome to Spector."}
          lead={
            claims
              ? "Answer a few questions and your page fills in. Nothing is public until you publish it."
              : "Three quick questions and your workspace is ready. You can change any of this later."
          }
        >
          {claims ? <PhotoPick name={draft.name} photo={photo} onChange={setPhoto} /> : null}
          <Field label="Your name" error={shown.name} hint={claims ? undefined : "How your firm and your clients will see you."}>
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
          {claims && !student ? (
            <Field label="Your firm" error={shown.firmName} hint="Or the name you practice under.">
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
            </Field>
          ) : null}
          {asksRole ? <ChoiceCards
            label="What do you do?"
            value={draft.role}
            onChange={chooseRole}
            options={ONBOARDING_ROLES}
            columns={2}
            error={shown.role}
            errorId="onboarding-role-error"
          /> : null}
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
          <StepButtons />
          {claims ? (
            <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
              {asksRole ? null : (
                <button type="button" className={QUIET_LINK} onClick={() => setAsksRole(true)}>
                  {student ? "Not a law student?" : "Not a lawyer?"}
                </button>
              )}
              {student ? null : (
                <button type="button" className={QUIET_LINK} onClick={() => setStep("joining")}>
                  My firm already uses Spector
                </button>
              )}
            </p>
          ) : null}
        </StepFrame>
      ) : null}

      {step === "practice" ? (
        <StepFrame form={continues(() => next("practice"))} headingRef={heading} title={student ? "What are you looking for?" : claims ? "What do you practice?" : "Tell us about your practice"} lead={claims ? (student ? "Firms search by these." : "Clients search by these.") : "Spector uses this to set up your workspace and your research."}>
          {claims ? null : <ChoiceCards
            label="Who is this workspace for?"
            value={draft.setup}
            onChange={chooseSetup}
            options={student ? STUDENT_SETUPS : ONBOARDING_SETUPS}
            error={shown.setup}
            errorId="onboarding-setup-error"
          />}
          {answers.setup === "solo" || answers.setup === "firm" ? (
            <>
              {student || claims ? null : <Field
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
              {answers.setup === "firm" ? (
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
                hint={student ? "Where you study or want to work." : answers.setup === "solo" ? "Where you're admitted to practice." : undefined}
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
          {student && answers.setup === "solo" ? (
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
          <StepButtons onBack={() => setStep("you")} />
        </StepFrame>
      ) : null}

      {step === "bar" ? (
        <StepFrame
          form={continues(() => finishBar(false))}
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
          <StepButtons onBack={() => back("bar")} onSkip={() => finishBar(true)} />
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
            <Button type="button" variant="secondary" size="lg" onClick={() => setStep(claims ? "you" : "practice")}>
              <ArrowLeft aria-hidden className="size-4" />
              Back
            </Button>
          </div>
        </StepFrame>
      ) : null}

      {step === "work" ? (
        <StepFrame
          form={student ? { action: finish, onKeyDown: keepEnter, onSubmit: (e) => { if (!complete("work")) e.preventDefault(); } } : continues(() => next("work"))}
          headingRef={heading}
          title={student ? "What have you done so far?" : "What should people know about you?"}
          lead={student ? "Classes count. So do clinics, moot court and part-time jobs." : "A few lines are plenty. Leave out client names and anything confidential."}
        >
          <div className="flex flex-col gap-2">
            <Field label="One line about you" error={shown.headline} hint={student ? undefined : "We started this from your practice areas. Make it yours."} optional>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={suggested}
                  maxLength={HEADLINE_MAX}
                  placeholder={student ? "Second-year student drawn to family law" : undefined}
                  onChange={(e) => writeHeadline(e.target.value)}
                />
              )}
            </Field>
            <AdNotes notes={notesOn("headline")} onText={writeHeadline} onCertify={certify} />
          </div>
          <div className="flex flex-col gap-2">
            <Field label="About" error={shown.bio} optional>
              {(ids) => (
                <Textarea
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={draft.bio}
                  maxLength={BIO_MAX}
                  rows={4}
                  placeholder={student ? "What you study, what you’re good at and what you want to learn." : "Who you help, how you work and what clients can expect."}
                  onChange={(e) => change("bio", e.target.value)}
                />
              )}
            </Field>
            <AdNotes notes={notesOn("bio")} onText={(text) => change("bio", text)} onCertify={certify} />
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium text-ink">
              Experience<span className="ml-0.5 font-normal text-muted"> Optional</span>
            </h2>
            <ExperienceFields student={student} value={draft.experience} error={shown.experience} onChange={(v) => change("experience", v)} notes={notesOn("experience")} onCertify={certify} />
          </div>
          {lawyerPage && (naming || certifications.length > 0) ? (
            <div data-ad="certifications" className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-ink">Who certified you?</h2>
              <CertificationFields value={certifications} error={shown.certifications} onChange={(v) => change("certifications", v)} />
            </div>
          ) : null}
          {student ? (
            <Field label="Skills" error={shown.skills} hint="Separate them with commas." optional>
              {(ids) => (
                <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={draft.skills} placeholder="Legal research, moot court" onChange={(e) => change("skills", e.target.value)} />
              )}
            </Field>
          ) : null}
          {student ? (
            <>
              <Hidden draft={answers} timezone={timezone} intent={intent} />
              <PublishButtons failed={result.failed} pending={pending} onBack={() => back("work")} note="Firms signed in to Spector can find your page, and anyone with its link can open it. You can take it down any time." />
            </>
          ) : (
            <StepButtons onBack={() => back("work")} />
          )}
        </StepFrame>
      ) : null}

      {step === "clients" ? (
        <StepFrame
          form={{
            action: finish,
            onKeyDown: keepEnter,
            onSubmit: (e) => {
              if (draft.consult !== "paid" || draft.consultPrice) return;
              e.preventDefault();
              setShown((s) => ({ ...s, consultFee: "Add a price, or choose Decide later" }));
              setStopped((n) => n + 1);
            },
          }}
          headingRef={heading}
          title="What do clients ask first?"
          lead="Say it once and your page answers for you. Leave any of it blank if you like."
        >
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
          <Hidden draft={answers} timezone={timezone} intent={intent} />
          <PublishButtons
            failed={result.failed}
            pending={pending}
            onBack={() => back("clients")}
            note={`Your page gets its own link that anyone can open. ${draft.bars.some((b) => b.barNumber.trim()) ? "It joins the directory once we’ve checked your bar admission." : "To join the directory, add your bar admission later."} You can take it down any time.`}
          />
        </StepFrame>
      ) : null}

      {step === "answers" ? (
        <StepFrame form={{ action: finish }} headingRef={heading} title="How should Spector answer?" lead="Every answer still shows its sources. This only sets how much you read first.">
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

          <Hidden draft={answers} timezone={timezone} intent={intent} />
          <FinishButtons failed={result.failed} pending={pending} onBack={() => back("answers")} label="Open my workspace" />
          <p className="text-sm text-muted">{`Your ${TRIAL_DAYS}-day free trial starts when it opens. No card needed.`}</p>
        </StepFrame>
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

/** The end of a page: put it on the web now, or keep it and publish later. */
function PublishButtons({ failed, pending, onBack, note }: { failed?: string; pending: boolean; onBack: () => void; note: string }) {
  return (
    <div className="flex flex-col gap-4 border-t border-line pt-5">
      <p className="text-sm text-ink-2">{note}</p>
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {failed}
        </p>
      ) : null}
      {/* On a phone Publish takes its own full row above the other two. */}
      <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_auto_auto]">
        <Button type="button" variant="ghost" size="lg" onClick={onBack} disabled={pending} className="justify-self-start max-sm:row-start-2">
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Button>
        <Button type="submit" name="publish" value="no" variant="ghost" size="lg" disabled={pending} className="justify-self-end max-sm:row-start-2">
          Save for later
        </Button>
        <Button type="submit" name="publish" value="yes" variant="primary" size="lg" disabled={pending} className="px-5 max-sm:col-span-2 max-sm:row-start-1">
          {pending ? "Making your page…" : "Publish my page"}
        </Button>
      </div>
    </div>
  );
}

/** What a step points at when an answer is missing: a field, or the first choice of a group. */
const FIRST_PROBLEM = '[aria-invalid="true"], [aria-describedby$="-error"] button';

/** Enter in a field never decides between "publish" and "save for later": only their buttons do. */
const keepEnter = (e: React.KeyboardEvent) => {
  if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
};

const QUIET_LINK = "cursor-pointer underline decoration-line-strong underline-offset-4 hover:text-ink";

/** The photo, chosen here and sent with the last step. */
function PhotoPick({ name, photo, onChange }: { name: string; photo: { blob: Blob; url: string } | null; onChange: (p: { blob: Blob; url: string } | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    try {
      const blob = await squarePhoto(file);
      if (photo) URL.revokeObjectURL(photo.url);
      onChange({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setProblem(e instanceof PhotoProblem ? e.message : "Couldn't read that photo. Try another.");
    }
  };
  return (
    <div className="flex items-center gap-4">
      <span aria-hidden className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full bg-cta-soft text-cta-ink">
        {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, still only in this browser */}
        {photo ? <img src={photo.url} alt="" className="size-full object-cover" /> : <Camera className="size-5" />}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => input.current?.click()}>
          {photo ? "Change photo" : "Add a photo"}
        </Button>
        <p role={problem ? "alert" : undefined} className={problem ? "text-xs text-danger" : "text-xs text-muted"}>
          {problem ?? (photo ? `Looking good${name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ""}.` : "Optional. We crop it to a square.")}
        </p>
      </div>
      <input
        ref={input}
        type="file"
        aria-label="Your photo"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** What the headline field holds: a lawyer's starts from their practice areas, a student's is empty until typed. */
const headlineFor = (d: Draft) => (d.role === "student" ? d.headline : headlineOf(d));

/** Every answer as form fields, for the one submit at the end. */
function Hidden({ draft, timezone, intent }: { draft: Draft; timezone: string; intent: SignUpIntent }) {
  // Only a page being claimed says anything to clients: nothing is written for anyone else.
  const forClients = intent !== undefined && draft.role === "attorney";
  const page = intent !== undefined && canClaim(draft.role);
  return (
    <>
      {intent ? <input type="hidden" name="intent" value={intent} /> : null}
      {page ? (
        <>
          <input type="hidden" name="headline" value={headlineFor(draft)} />
          <input type="hidden" name="bio" value={draft.bio} />
          <input type="hidden" name="experience" value={JSON.stringify(draft.experience)} />
          <input type="hidden" name="certifications" value={JSON.stringify(draft.certifications)} />
          <input type="hidden" name="skills" value={draft.skills} />
        </>
      ) : null}
      {forClients ? (
        <>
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

type StepForm = Pick<React.ComponentProps<"form">, "action" | "noValidate" | "onKeyDown" | "onSubmit">;

/** One step: its heading, then its questions. `form` is what sending it does; a step that only tells has none. */
function StepFrame({
  headingRef,
  title,
  lead,
  form,
  children,
}: {
  headingRef: React.Ref<HTMLHeadingElement>;
  title: string;
  lead: React.ReactNode;
  form?: StepForm;
  children: React.ReactNode;
}) {
  const step = (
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
  return form ? <form {...form}>{step}</form> : step;
}

function StepButtons({ onBack, onSkip }: { onBack?: () => void; onSkip?: () => void }) {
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
        <Button type="submit" variant="primary" size="lg" className="px-5">
          Continue
        </Button>
      </div>
    </div>
  );
}
