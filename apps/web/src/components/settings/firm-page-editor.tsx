"use client";

import { adStates, BIO_MAX, HEADLINE_MAX, US_STATES, type FirmPage, type FirmPageField } from "@spector/core";
import { Check, Clock3, Minus } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { saveFirmPage } from "@/app/(paper)/(app)/settings/firm/page/actions";
import { AdNotes, goTo, useFirmAdNotes } from "@/components/profile/ad-notes";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, Field, Input, Select, Textarea } from "@/components/ui";
import type { FirmRosterRow, OwnFirmPage } from "@/server/firm-page";
import { Section } from "./settings-form";

/*
 * Settings, Firm, Public page (S11). The firm writes a few lines; its lawyers, their areas and languages come from
 * their own published profiles. Beside the form: whether the page is public, and who's on it. The page is an
 * advertisement, so its words get the notes a lawyer's do (S7); the firm may keep them.
 */

const NO_STATE = "none";
const STATE_OPTIONS = [{ value: NO_STATE, label: "No state" }, ...US_STATES.map((s) => ({ value: s.code, label: s.name }))];
const ORDER: readonly FirmPageField[] = ["headline", "about", "founded", "phone", "website", "street", "city", "state"];
const WHY: Record<FirmRosterRow["state"], string> = {
  listed: "On the page",
  unchecked: "Waiting for a bar check",
  unpublished: "No public profile yet",
};

export function FirmPageEditor({ view, host }: { view: OwnFirmPage; host: string }) {
  const { notify } = useShell();
  const [saved, setSaved] = useState(view.page);
  const [draft, setDraft] = useState(view.page);
  const [slug, setSlug] = useState(view.slug);
  const [published, setPublished] = useState(view.published);
  const [errors, setErrors] = useState<Partial<Record<FirmPageField, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [doing, setDoing] = useState<"save" | "publish" | null>(null);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const states = useMemo(() => adStates(view.states.map((state) => ({ state })), draft.state), [view.states, draft.state]);
  // Where to reach them can wait until there's a page to speak of.
  const notes = useFirmAdNotes(draft, states).filter((n) => n.id !== "reach" || slug || draft.headline || draft.about);

  if (!view.canEdit) return <Reading view={view} host={host} />;

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const listed = view.roster.filter((r) => r.state === "listed").length;
  const live = published && listed > 0;

  const change = <K extends FirmPageField>(field: K, value: FirmPage[K]) => {
    setDraft((d) => ({ ...d, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
    setFailure(null);
  };
  const send = (next: boolean) => {
    setDoing(next === published ? "save" : "publish");
    start(async () => {
      const r = await saveFirmPage({ page: draft, published: next }).catch(() => ({ ok: false as const, message: "Couldn't save the page. Try again.", errors: undefined }));
      if (!r.ok) {
        setErrors(r.errors ?? {});
        setFailure(r.message);
        const first = ORDER.find((f) => r.errors?.[f]);
        if (first) form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
        return;
      }
      setSaved(r.page);
      setDraft(r.page);
      setSlug(r.slug);
      setPublished(r.published);
      setErrors({});
      setFailure(null);
      notify(next === published ? "Page saved" : !next ? "Page taken down" : listed > 0 ? "Page published" : "Saved. It goes public with your first listed lawyer");
    });
  };
  const text = (field: "headline" | "phone" | "website" | "street" | "city", label: string, extra: { hint?: string; placeholder?: string; autoComplete?: string; maxLength?: number; type?: string } = {}) => {
    const { hint, ...input } = extra;
    return (
      <Field label={label} optional hint={hint} error={errors[field]}>
        {({ id, describedBy, invalid }) => (
          <Input id={id} data-field={field} aria-describedby={describedBy} invalid={invalid} value={draft[field]} onChange={(e) => change(field, e.target.value)} {...input} />
        )}
      </Field>
    );
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form
        ref={form}
        noValidate
        className="flex min-w-0 flex-col gap-4 max-lg:order-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !pending) send(published);
        }}
      >
        <Section title="What people read first">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              {text("headline", "In one line, what the firm does", { placeholder: "Family law for Brooklyn and Queens", maxLength: HEADLINE_MAX })}
              <AdNotes notes={notes.filter((n) => n.field === "headline")} onText={(t) => change("headline", t)} />
            </div>
            <div className="flex flex-col gap-2">
              <Field label="About the firm" optional hint="Who you help and how you work. Say only what you can stand behind." error={errors.about}>
                {({ id, describedBy, invalid }) => (
                  <Textarea id={id} data-field="about" rows={7} maxLength={BIO_MAX} aria-describedby={describedBy} aria-invalid={invalid} value={draft.about} onChange={(e) => change("about", e.target.value)} />
                )}
              </Field>
              <AdNotes notes={notes.filter((n) => n.field === "about")} onText={(t) => change("about", t)} />
            </div>
            <Field label="Year founded" optional error={errors.founded}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  data-field="founded"
                  inputMode="numeric"
                  maxLength={4}
                  className="max-w-28"
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={draft.founded ?? ""}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "");
                    change("founded", digits ? Number(digits) : null);
                  }}
                />
              )}
            </Field>
          </div>
        </Section>
        <Section title="How to reach you">
          <div className="grid gap-5 sm:grid-cols-2">
            {text("phone", "Phone", { type: "tel", autoComplete: "tel", maxLength: 40 })}
            {text("website", "Website", { placeholder: "hale-ortiz.com", autoComplete: "url", maxLength: 300 })}
            <div className="sm:col-span-2">{text("street", "Street address", { autoComplete: "address-line1", maxLength: 160 })}</div>
            {text("city", "City", { autoComplete: "address-level2", maxLength: 80 })}
            <Field label="State" optional error={errors.state}>
              {({ id, describedBy }) => <Select id={id} aria-describedby={describedBy} value={draft.state ?? NO_STATE} onValueChange={(v) => change("state", v === NO_STATE ? null : v)} options={STATE_OPTIONS} />}
            </Field>
            <div className="sm:col-span-2 has-[>:empty]:hidden">
              <AdNotes notes={notes.filter((n) => n.id === "reach")} />
            </div>
          </div>
        </Section>
        {failure ? <Callout tone="danger">{failure}</Callout> : null}
        {notes.length > 0 ? (
          <p className="text-sm text-ink-2">
            {notes.length === 1 ? "There’s a note above about your state’s advertising rules." : `There are ${notes.length} notes above about your state’s advertising rules.`}{" "}
            <button type="button" className="cursor-pointer font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current" onClick={() => goTo(`[data-field="${notes[0]!.field}"]`)}>
              Show me
            </button>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {dirty && !pending ? <span className="text-sm text-muted">Unsaved changes</span> : null}
          <Button type="submit" variant={published ? "primary" : "secondary"} disabled={!dirty || pending} loading={pending && doing === "save"}>
            Save
          </Button>
          {published ? null : (
            <Button variant="primary" disabled={pending} loading={pending && doing === "publish"} onClick={() => send(true)}>
              Publish
            </Button>
          )}
        </div>
      </form>

      <aside aria-label="Where the page stands" className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
        <Section title={live ? "Your page is public" : published ? "Almost there" : "Not public yet"}>
          <p className="text-sm text-ink-2">
            {live
              ? "Anyone can open it. Changes show as soon as you save."
              : published
                ? "It goes public as soon as one of your lawyers is in the directory. You don't need to do anything else here."
                : listed > 0
                  ? "Publish it when it says what you want."
                  : "Publish it when it says what you want. It also needs one lawyer in the directory, so nobody can put up a firm that isn't real."}
          </p>
          {slug ? <p className="mt-3 text-sm break-all text-muted">{`${host}/firms/${slug}`}</p> : null}
          {published ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {live ? (
                <Button asChild>
                  <Link href={`/firms/${slug}`} target="_blank">
                    View page
                  </Link>
                </Button>
              ) : null}
              <Button variant="ghost" disabled={pending} loading={pending && doing === "publish"} onClick={() => send(false)}>
                Take down
              </Button>
            </div>
          ) : null}
        </Section>
        <Section title="Your lawyers">
          {view.roster.length > 0 ? (
            <ul className="-my-1 divide-y divide-line">
              {view.roster.map((r) => (
                <li key={r.userId} className="flex items-start gap-2.5 py-2.5">
                  {r.state === "listed" ? (
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ok-mark" />
                  ) : r.state === "unchecked" ? (
                    <Clock3 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  ) : (
                    <Minus aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  )}
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium break-words text-ink">{r.name}</span>
                    <span className="text-muted">{WHY[r.state]}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-2">Nobody here is marked as a lawyer yet. Each lawyer says so on their own profile.</p>
          )}
          <p className="mt-3 text-sm text-muted">
            Each lawyer publishes their own profile, in{" "}
            <Link href="/settings/profile" className="text-cta-ink underline underline-offset-2">
              Your profile
            </Link>
            .
          </p>
        </Section>
      </aside>
    </div>
  );
}

/** What everyone else at the firm sees: whether there's a page, and where. */
function Reading({ view, host }: { view: OwnFirmPage; host: string }) {
  return (
    <Section title={view.published ? "The firm has published its page" : "The firm hasn't published a page"}>
      <p className="text-sm text-ink-2">
        {view.published ? "It's public while one of the firm's lawyers is in the directory. " : ""}Only owners and admins can change it.
      </p>
      {view.published && view.slug ? <p className="mt-3 text-sm break-all text-muted">{`${host}/firms/${view.slug}`}</p> : null}
    </Section>
  );
}
