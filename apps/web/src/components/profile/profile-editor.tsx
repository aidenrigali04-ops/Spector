"use client";

import {
  BIO_MAX,
  CONSULT_LENGTHS,
  FEE_MODELS,
  HEADLINE_MAX,
  MEETS,
  PRACTICE_AREAS,
  PROFILE_HIDEABLE,
  PROFILE_VISIBILITIES,
  SCHOOL_MAX,
  SCHOOL_YEARS,
  STUDENT_VISIBILITIES,
  US_STATES,
  profileCopy,
  splitLanguages,
  termLabel,
  upcomingTerms,
  type MemberProfile,
  type MemberProfileField,
  type ProfileHideable,
} from "@spector/core";
import { useRef, useState, useTransition } from "react";
import { publishOwnProfile, removeOwnPhoto, saveOwnProfile, uploadOwnPhoto, withdrawOwnProfile } from "@/app/(paper)/(app)/settings/profile/actions";
import { ChoiceCards } from "@/components/onboarding/choice-cards";
import { ToggleGroup } from "@/components/settings/firm-profile-form";
import { Section } from "@/components/settings/settings-form";
import { Button, Callout, Checkbox, Field, Input, Segmented, Select, Switch, Textarea } from "@/components/ui";
import type { CopyState, OwnProfileView } from "@/server/member-profiles";
import { BarAdmissions } from "./bar-admissions";
import { PersonAvatar, ProfileCard } from "./profile-card";

/*
 * Settings → Your profile (S3): the editor on the left, a live preview on the right. The preview shows the profile as
 * colleagues see it (everything) or as it would be published (without the hidden fields). Saving keeps the profile;
 * publishing makes a copy for the web, live at once or after the firm's approval.
 */

const PRACTICE_IDS = PRACTICE_AREAS.map((p) => p.id);
const STATE_OPTIONS = [{ value: "none", label: "No state" }, ...US_STATES.map((s) => ({ value: s.code, label: s.name }))];
const same = (a: MemberProfile, b: MemberProfile) => JSON.stringify(a) === JSON.stringify(b);

export function ProfileEditor({ view }: { view: OwnProfileView }) {
  const [saved, setSaved] = useState(view.profile);
  const [draft, setDraft] = useState(view.profile);
  // Languages as typed, so a trailing comma survives until the field is left.
  const [languagesText, setLanguagesText] = useState(view.profile.languages.join(", "));
  const [skillsText, setSkillsText] = useState(view.profile.skills.join(", "));
  const [errors, setErrors] = useState<Partial<Record<MemberProfileField, string>>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [preview, setPreview] = useState<"firm" | "published">("firm");
  const [photo, setPhoto] = useState(view.photo);
  const [pending, start] = useTransition();
  const dirty = !same(saved, draft);

  const change = <K extends keyof MemberProfile>(key: K, value: MemberProfile[K]) => {
    setDraft((d) => {
      const next = { ...d, [key]: value };
      if (key === "practicingLawyer" && value === true) next.lawStudent = false;
      // Only a lawyer's or a student's profile leaves the firm.
      if (!next.practicingLawyer && !next.lawStudent) next.visibility = "firm";
      return next;
    });
    setErrors((e) => {
      const rest = { ...e };
      delete rest[key as MemberProfileField];
      return rest;
    });
    setMessage(null);
  };

  const save = () =>
    start(async () => {
      const answer = await saveOwnProfile(draft);
      if (answer.ok) {
        setSaved(answer.profile);
        setDraft(answer.profile);
        setLanguagesText(answer.profile.languages.join(", "));
        setSkillsText(answer.profile.skills.join(", "));
        setErrors({});
        setMessage({ tone: "ok", text: "Saved." });
      } else {
        setErrors(answer.errors ?? {});
        setMessage({ tone: "danger", text: answer.message });
      }
    });

  const person = view.person;
  const shown = preview === "firm" ? { ...draft, hidden: [] } : draft;
  const card = profileCopy(shown, { ...person, photo }, view.firm.name);
  if (preview === "firm" && !card.email) card.email = person.email;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Section id="profile-about" title="About you" description={`${person.name}${person.title ? ` · ${person.title}` : ""} at ${view.firm.name}. Your name and title come from your account.`}>
          <div className="flex flex-col gap-5">
            <PhotoField name={person.name} photo={photo} onChange={setPhoto} live={view.live !== null} />
            <label className="flex items-start justify-between gap-4">
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-ink">I&apos;m a practicing lawyer</span>
                <span className="text-xs text-muted">Publish a page clients can find you by.</span>
              </span>
              <Switch checked={draft.practicingLawyer} onCheckedChange={(on) => change("practicingLawyer", on)} aria-label="I'm a practicing lawyer" />
            </label>
            {draft.practicingLawyer ? null : (
              <label className="flex items-start justify-between gap-4">
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-ink">I&apos;m a law student or recent graduate</span>
                  <span className="text-xs text-muted">Publish a page firms can find you by.</span>
                </span>
                <Switch checked={draft.lawStudent} onCheckedChange={(on) => change("lawStudent", on)} aria-label="I'm a law student or recent graduate" />
              </label>
            )}
            {draft.lawStudent ? (
              <StudentFields draft={draft} errors={errors} skillsText={skillsText} onSkillsText={setSkillsText} change={change} />
            ) : null}
            <Field label="Headline" error={errors.headline} hint={`One line on what you do. ${HEADLINE_MAX - [...draft.headline].length} characters left.`} optional>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={draft.headline}
                  maxLength={HEADLINE_MAX}
                  placeholder={draft.lawStudent ? "Second-year student drawn to family law" : "Employment lawyer for growing companies"}
                  onChange={(e) => change("headline", e.target.value)}
                />
              )}
            </Field>
            <Field label="About" error={errors.bio} hint={`${BIO_MAX - [...draft.bio].length} characters left.`} optional>
              {(ids) => (
                <Textarea
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={draft.bio}
                  maxLength={BIO_MAX}
                  rows={5}
                  placeholder={draft.lawStudent ? "What you study, work you're proud of, and what you want to learn." : "Who you help, how you work, and what clients can expect."}
                  onChange={(e) => change("bio", e.target.value)}
                />
              )}
            </Field>
          </div>
        </Section>

        <Section title={draft.lawStudent ? "Interests" : "Practice"}>
          <div className="flex flex-col gap-5">
            <ToggleGroup
              label="Practice areas"
              options={PRACTICE_AREAS}
              value={draft.practiceAreas}
              error={errors.practiceAreas}
              groupRef={() => {}}
              onToggle={(id) =>
                change("practiceAreas", draft.practiceAreas.includes(id) ? draft.practiceAreas.filter((p) => p !== id) : PRACTICE_IDS.filter((p) => p === id || draft.practiceAreas.includes(p)))
              }
            />
            <Field label="Languages" error={errors.languages} hint="Separate them with commas." optional>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={languagesText}
                  placeholder="English, Spanish"
                  onChange={(e) => {
                    setLanguagesText(e.target.value);
                    change("languages", splitLanguages(e.target.value));
                  }}
                  onBlur={() => setLanguagesText(draft.languages.join(", "))}
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="City" error={errors.city} optional>
                {(ids) => (
                  <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={draft.city} maxLength={80} onChange={(e) => change("city", e.target.value)} />
                )}
              </Field>
              <Field label="State" error={errors.state} optional>
                {(ids) => (
                  <Select
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    value={draft.state ?? "none"}
                    onValueChange={(v) => change("state", v === "none" ? null : v)}
                    options={STATE_OPTIONS}
                  />
                )}
              </Field>
            </div>
          </div>
        </Section>

        {draft.practicingLawyer ? <ClientFields draft={draft} errors={errors} change={change} /> : null}

        <Section id="profile-visibility" title="Who can see it" description="Colleagues at your firm always see your whole profile.">
          <div className="flex flex-col gap-5">
            <ChoiceCards
              label="Visibility"
              value={draft.visibility}
              onChange={(v) => change("visibility", v)}
              options={(draft.lawStudent ? STUDENT_VISIBILITIES : PROFILE_VISIBILITIES).map((v) => ({
                ...v,
                hint: v.id !== "firm" && !draft.practicingLawyer && !draft.lawStudent ? "For lawyers and law students." : v.hint,
              }))}
              error={errors.visibility}
              errorId="profile-visibility-error"
            />
            {draft.visibility !== "firm" ? (
              <label className="flex items-start justify-between gap-4">
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-ink">{draft.lawStudent ? "Open to offers" : "Taking new clients"}</span>
                  <span className="text-xs text-muted">
                    {draft.lawStudent ? "Firms can invite you to interview from your page." : "Clients can request a consultation from your page."}
                  </span>
                </span>
                <Switch
                  checked={draft.openToRequests}
                  onCheckedChange={(on) => change("openToRequests", on)}
                  aria-label={draft.lawStudent ? "Open to offers" : "Taking new clients"}
                />
              </label>
            ) : null}
            {draft.visibility !== "firm" ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium text-ink">Leave out of what you publish</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PROFILE_HIDEABLE.map((h) => (
                    <label key={h.id} className="flex items-center gap-2 text-sm text-ink">
                      <Checkbox
                        checked={draft.hidden.includes(h.id)}
                        onCheckedChange={(on) =>
                          change(
                            "hidden",
                            PROFILE_HIDEABLE.map((x) => x.id).filter((id) => (id === h.id ? on === true : draft.hidden.includes(id))) as ProfileHideable[],
                          )
                        }
                      />
                      {h.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
        </Section>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/95 px-1 py-3 backdrop-blur">
          <p role="status" className={message?.tone === "danger" ? "text-sm text-danger" : "text-sm text-muted"}>
            {message?.text ?? (dirty ? "You have changes that aren't saved." : "All changes saved.")}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" disabled={!dirty || pending} onClick={() => { setDraft(saved); setLanguagesText(saved.languages.join(", ")); setSkillsText(saved.skills.join(", ")); setErrors({}); setMessage(null); }}>
              Undo changes
            </Button>
            <Button type="button" variant="primary" disabled={!dirty || pending} onClick={save}>
              {pending ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </div>

        {saved.practicingLawyer ? <BarAdmissions admissions={view.admissions} name={person.name} /> : null}
        <PublishPanel view={view} saved={saved} dirty={dirty} />
      </div>

      <aside aria-label="Preview" className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted">Preview</p>
          <Segmented
            size="sm"
            aria-label="Preview as"
            value={preview}
            onValueChange={setPreview}
            options={[
              { value: "firm", label: "Your firm" },
              { value: "published", label: "Published" },
            ]}
          />
        </div>
        <ProfileCard data={card} />
        <p className="text-xs text-muted">
          {preview === "firm" ? "What your colleagues see in the team directory." : draft.visibility === "firm" ? "Nothing is published yet." : "What a published copy would show."}
        </p>
      </aside>
    </div>
  );
}

const FEE_IDS = FEE_MODELS.map((f) => f.id);
const MEET_IDS = MEETS.map((m) => m.id);

/** What someone choosing a lawyer asks first. All optional: the page shows only what's said here. */
function ClientFields({
  draft,
  errors,
  change,
}: {
  draft: MemberProfile;
  errors: Partial<Record<MemberProfileField, string>>;
  change: <K extends keyof MemberProfile>(key: K, value: MemberProfile[K]) => void;
}) {
  const kind = draft.consultFee === null ? "none" : draft.consultFee === 0 ? "free" : "paid";
  const toggled = <T extends string>(order: readonly T[], now: readonly T[], id: T) => order.filter((x) => (x === id ? !now.includes(id) : now.includes(x)));
  return (
    <Section title="For clients" description="What people ask first. Clients can filter by these, and your page shows only what you fill in.">
      <div className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="First consultation">
            {(ids) => (
              <Select
                id={ids.id}
                value={kind}
                onValueChange={(v) => change("consultFee", v === "none" ? null : v === "free" ? 0 : 100)}
                options={[
                  { value: "none", label: "Not shown" },
                  { value: "free", label: "Free" },
                  { value: "paid", label: "Paid" },
                ]}
              />
            )}
          </Field>
          {kind === "paid" ? (
            <Field label="Price in dollars" error={errors.consultFee}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  inputMode="numeric"
                  // At least 1: 0 is "Free", its own choice.
                  value={String(draft.consultFee)}
                  onChange={(e) => change("consultFee", Math.max(1, Number(e.target.value.replace(/\D/g, "").slice(0, 5))))}
                />
              )}
            </Field>
          ) : null}
          {kind !== "none" ? (
            <Field label="Length">
              {(ids) => (
                <Select
                  id={ids.id}
                  value={String(draft.consultMinutes ?? "none")}
                  onValueChange={(v) => change("consultMinutes", v === "none" ? null : Number(v))}
                  options={[{ value: "none", label: "Not shown" }, ...CONSULT_LENGTHS.map((m) => ({ value: String(m), label: `${m} minutes` }))]}
                />
              )}
            </Field>
          ) : null}
        </div>
        <ToggleGroup label="How you charge" options={FEE_MODELS} value={draft.feeModels} groupRef={() => {}} onToggle={(id) => change("feeModels", toggled(FEE_IDS, draft.feeModels, id))} />
        <ToggleGroup label="How you meet clients" options={MEETS} value={draft.meets} groupRef={() => {}} onToggle={(id) => change("meets", toggled(MEET_IDS, draft.meets, id))} />
      </div>
    </Section>
  );
}

/** What a law student adds: where they study, when they're free and what they're good at. */
function StudentFields({
  draft,
  errors,
  skillsText,
  onSkillsText,
  change,
}: {
  draft: MemberProfile;
  errors: Partial<Record<MemberProfileField, string>>;
  skillsText: string;
  onSkillsText: (text: string) => void;
  change: <K extends keyof MemberProfile>(key: K, value: MemberProfile[K]) => void;
}) {
  const [terms] = useState(() => {
    const next = upcomingTerms(new Date()).map((t) => ({ value: t.id, label: t.label }));
    // A term that has passed stays on the list while it's the one saved.
    const kept = draft.internTerm && !next.some((t) => t.value === draft.internTerm) ? [{ value: draft.internTerm, label: termLabel(draft.internTerm) }] : [];
    return [{ value: "any", label: "Any time" }, ...kept, ...next];
  });
  return (
    <>
      <Field label="School" error={errors.school} hint="Shown as you enter it. We don't check it.">
        {(ids) => (
          <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={draft.school} maxLength={SCHOOL_MAX} onChange={(e) => change("school", e.target.value)} />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Year" error={errors.schoolYear} optional>
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={draft.schoolYear ?? "none"}
              onValueChange={(v) => change("schoolYear", v === "none" ? null : (v as MemberProfile["schoolYear"]))}
              options={[{ value: "none", label: "Not shown" }, ...SCHOOL_YEARS.map((y) => ({ value: y.id, label: y.label }))]}
            />
          )}
        </Field>
        <Field label="Available" error={errors.internTerm}>
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={draft.internTerm ?? "any"}
              onValueChange={(v) => change("internTerm", v === "any" ? null : v)}
              options={terms}
            />
          )}
        </Field>
      </div>
      <Field label="Skills" error={errors.skills} hint="Separate them with commas." optional>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={skillsText}
            placeholder="Legal research, moot court"
            onChange={(e) => {
              onSkillsText(e.target.value);
              change("skills", splitLanguages(e.target.value));
            }}
            onBlur={() => onSkillsText(draft.skills.join(", "))}
          />
        )}
      </Field>
    </>
  );
}

const PHOTO_SIDE = 512;

class PhotoProblem extends Error {}

/**
 * The photo as it is stored: a square JPEG, at most 512 pixels a side, cut from the middle of a landscape photo and
 * from a little above the middle of a portrait one, where a face usually is. A transparent PNG gets a white ground.
 */
async function squarePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new PhotoProblem("That file isn't a photo this browser can read. Choose a JPEG, PNG or WebP.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  if (side < 128) {
    bitmap.close();
    throw new PhotoProblem("That photo is too small. Use one at least 128 pixels wide.");
  }
  const out = Math.min(PHOTO_SIDE, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out, out);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) * 0.3, side, side, 0, 0, out, out);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new PhotoProblem("Couldn't prepare that photo. Try another."))), "image/jpeg", 0.88),
  );
}

/** Your photo: upload, change or remove it. It saves on its own, apart from the rest of the profile. */
function PhotoField({ name, photo, onChange, live }: { name: string; photo: string | null; onChange: (id: string | null) => void; live: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const saved = live ? "Publish changes to show it on the web." : null;

  const pick = (file: File | undefined) => {
    if (!file) return;
    start(async () => {
      setNote(null);
      try {
        const form = new FormData();
        form.set("file", new File([await squarePhoto(file)], "photo.jpg", { type: "image/jpeg" }));
        const r = await uploadOwnPhoto(form);
        if (!r.ok) return setNote({ tone: "danger", text: r.message });
        onChange(r.photo);
        setNote({ tone: "ok", text: ["Photo saved.", saved].filter(Boolean).join(" ") });
      } catch (e) {
        setNote({ tone: "danger", text: e instanceof PhotoProblem ? e.message : "Couldn't upload your photo. Try again." });
      }
    });
  };
  const remove = () =>
    start(async () => {
      setNote(null);
      const r = await removeOwnPhoto();
      if (!r.ok) return setNote({ tone: "danger", text: r.message });
      onChange(null);
      setNote({ tone: "ok", text: ["Photo removed.", saved].filter(Boolean).join(" ") });
    });

  return (
    <div className="flex items-center gap-4">
      <PersonAvatar name={name} photo={photo} size={72} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => input.current?.click()}>
            {pending ? "Saving…" : photo ? "Change photo" : "Upload photo"}
          </Button>
          {photo ? (
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={remove}>
              Remove
            </Button>
          ) : null}
        </div>
        <p role={note?.tone === "danger" ? "alert" : "status"} className={note?.tone === "danger" ? "text-xs text-danger" : "text-xs text-muted"}>
          {note?.text ?? "A clear photo of your face. It's cropped to a square."}
        </p>
      </div>
      <input
        ref={input}
        type="file"
        name="photo"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

const STATUS_WORDS: Record<CopyState["status"], string> = {
  published: "Live",
  pending: "Waiting for approval",
  rejected: "Turned down",
};

/** Publishing: what is live, what is waiting or was turned down, and the buttons. */
function PublishPanel({ view, saved, dirty }: { view: OwnProfileView; saved: MemberProfile; dirty: boolean }) {
  const [pending, start] = useTransition();
  const [answer, setAnswer] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const student = saved.lawStudent;
  const path = view.slug ? `/${student ? "interns" : "lawyers"}/${view.slug}` : null;
  const checked = view.admissions.some((a) => a.status === "verified");
  const firmOnly = saved.visibility === "firm";
  const live = view.live;
  const latest = view.latest;

  const publish = () =>
    start(async () => {
      const r = await publishOwnProfile();
      setAnswer(
        r.ok
          ? { tone: "ok", text: r.status === "published" ? "Published." : "Sent to your firm's owners and admins for approval." }
          : { tone: "danger", text: r.message },
      );
    });
  const withdraw = () =>
    start(async () => {
      const r = await withdrawOwnProfile();
      setAnswer(r.ok ? { tone: "ok", text: "Taken down. Your profile is back inside the firm." } : { tone: "danger", text: r.message ?? "" });
    });

  return (
    <Section id="profile-publish" title="Publishing" description={view.needsApproval && !view.administers ? "Your firm approves profiles before they're published." : undefined}>
      <div className="flex flex-col gap-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted">On the web</dt>
            <dd className="text-ink">{live ? `${STATUS_WORDS.published} · ${live.visibility === "link" ? "Link only" : student ? "Firms on Spector" : "Public"}` : "Not published"}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted">Address</dt>
            <dd className="truncate text-ink">
              {path && live ? (
                <a href={path} target="_blank" rel="noopener" className="text-cta-ink underline-offset-4 hover:underline">
                  {path}
                </a>
              ) : (
                (path ?? "Made when you first save")
              )}
            </dd>
          </div>
        </dl>
        {live?.visibility === "public" && !student && !checked ? (
          <Callout tone="info" title="Not in the directory yet">
            Your page works by link. It joins the directory once a bar admission of yours has been checked.
          </Callout>
        ) : null}
        {latest ? (
          <Callout tone={latest.status === "rejected" ? "warn" : "info"} title={STATUS_WORDS[latest.status]}>
            {latest.status === "rejected"
              ? latest.note
                ? `Your firm's note: ${latest.note}`
                : "Your firm turned down the last copy. Change your profile, then publish again."
              : "Your newest copy waits for your firm's owner or an admin. What's live stays live until then."}
          </Callout>
        ) : null}
        {answer ? (
          <p role="status" className={answer.tone === "danger" ? "text-sm text-danger" : "text-sm text-muted"}>
            {answer.text}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="primary" disabled={pending || dirty || firmOnly} onClick={publish}>
            {live ? "Publish changes" : "Publish profile"}
          </Button>
          {live || latest?.status === "pending" ? (
            <Button type="button" variant="secondary" disabled={pending} onClick={withdraw}>
              Take it down
            </Button>
          ) : null}
        </div>
        {firmOnly ? <p className="text-xs text-muted">Choose who can see it and save before publishing.</p> : dirty ? <p className="text-xs text-muted">Save your changes first.</p> : null}
      </div>
    </Section>
  );
}
