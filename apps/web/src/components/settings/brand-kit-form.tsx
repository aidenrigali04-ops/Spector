"use client";

import {
  BRAND_FONTS,
  BRAND_LOGO_MAX_BYTES,
  MIN_CONTRAST,
  brandFontStack,
  brandShades,
  contrast,
  parseBrandKit,
  readableShade,
  type BrandKit,
  type BrandKitField,
} from "@spector/core";
import clsx from "clsx";
import { useId, useRef, useState, type ReactNode } from "react";
import { publishBrandKit, saveBrandDraft, uploadBrandLogo, type BrandRefusal } from "@/app/(paper)/(app)/settings/brand/actions";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, Dialog, Field, Input, Segmented, Spinner, Textarea } from "@/components/ui";
import { BRAND_FONT_VARIABLES } from "@/lib/brand-fonts";
import { BrandPreview, PREVIEW_LABELS, type PreviewKind } from "./brand-preview";

/*
 * Settings → Brand (Phase 1, Slice 2). Owners and admins edit a draft beside a live preview, save it, then review
 * the portal, an email and an invoice side by side and publish. Everyone else sees the published brand.
 */

type PublishedKit = BrandKit & { at: string; by: string | null };
type Errors = Partial<Record<BrandKitField, string>>;
type LogoField = "logoLight" | "logoDark";

export interface BrandKitFormProps {
  initial: BrandKit;
  published: PublishedKit | null;
  canEdit: boolean;
  roleLabel: string;
  firmName: string;
  timeZone: string;
  /** False in a personal workspace, which has no brand. */
  isFirm: boolean;
  /** This site's own host, which the portal is on, e.g. `localhost:3000`. */
  portalDomain: string;
}

const FIELDS: BrandKitField[] = [
  "color",
  "font",
  "portalAddress",
  "senderName",
  "replyTo",
  "footerContact",
  "privacyUrl",
  "logoLight",
  "logoDark",
];
const FIELD_WORDS: Record<BrandKitField, string> = {
  color: "colour",
  font: "font",
  portalAddress: "portal address",
  senderName: "sender name",
  replyTo: "reply-to address",
  footerContact: "footer",
  privacyUrl: "privacy notice link",
  logoLight: "logo for light backgrounds",
  logoDark: "logo for dark backgrounds",
};
const KINDS: PreviewKind[] = ["portal", "email", "invoice"];
const HEX = /^#[0-9a-f]{6}$/;
const BAD_COLOR = "Enter a colour as # and six hex digits";
/** The colour typed, as stored (`#0f766e`), with or without its `#`; null when it isn't one. */
function typedColor(text: string): string | null {
  const t = text.trim().toLowerCase();
  const hex = t.startsWith("#") ? t : `#${t}`;
  return HEX.test(hex) ? hex : null;
}

const kitOf = (k: BrandKit): BrandKit => Object.fromEntries(FIELDS.map((f) => [f, k[f]])) as unknown as BrandKit;
const changesBetween = (a: BrandKit, b: BrandKit) => FIELDS.filter((f) => a[f] !== b[f]);
const listWords = (words: string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
const fontLabel = (id: string) => BRAND_FONTS.find((f) => f.id === id)?.label ?? id;

function publishedLine(p: PublishedKit, timeZone: string) {
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(new Date(p.at));
  return `Published ${when}${p.by ? ` by ${p.by}` : ""}`;
}

/** What a typed portal address becomes as it's typed: lowercase, hyphens for spaces, nothing an address can't hold. */
function asAddress(typed: string): string {
  return typed
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 40);
}

export function BrandKitForm(props: BrandKitFormProps) {
  if (!props.isFirm)
    return (
      <Callout title="Only a firm has a brand.">
        The logo, colour and font clients see on the portal, emails and invoices belong to a firm. Switch to your firm
        to see or change its brand.
      </Callout>
    );
  return props.canEdit ? <BrandEditor {...props} /> : <BrandReader {...props} />;
}

// ───────────────────────────── reading ─────────────────────────────

function BrandReader({ initial, published, roleLabel, firmName, timeZone, portalDomain }: BrandKitFormProps) {
  const kit = published ? kitOf(published) : initial;
  const rows: { label: string; value: ReactNode }[] = [
    {
      label: "Brand colour",
      value: (
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-3.5 rounded-sm border border-line" style={{ background: kit.color }} />
          {kit.color}
        </span>
      ),
    },
    { label: "Font", value: fontLabel(kit.font) },
    { label: "Portal address", value: `${portalDomain}/portal/${kit.portalAddress}` },
    { label: "Sender name", value: kit.senderName },
    { label: "Reply-to address", value: kit.replyTo || "The sender's own address" },
    { label: "Your role", value: roleLabel },
  ];
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">
        {published
          ? publishedLine(published, timeZone)
          : "The firm hasn't published a brand yet. Clients will see this until it does."}
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        {KINDS.map((k) => (
          <BrandPreview key={k} kind={k} kit={kit} firmName={firmName} portalDomain={portalDomain} />
        ))}
      </div>
      <dl className="divide-y divide-line rounded-lg border border-line bg-card">
        {rows.map((r) => (
          <div key={r.label} className="flex gap-6 px-4 py-3 text-sm max-sm:flex-col max-sm:gap-1">
            <dt className="w-40 shrink-0 text-muted">{r.label}</dt>
            <dd className="min-w-0 text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted">Only owners and admins can change the brand.</p>
    </div>
  );
}

// ───────────────────────────── editing ─────────────────────────────

function BrandEditor({ initial, published, firmName, timeZone, portalDomain }: BrandKitFormProps) {
  const { notify } = useShell();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [colorText, setColorText] = useState(initial.color);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "publish" | null>(null);
  const [uploading, setUploading] = useState<LogoField | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [previewKind, setPreviewKind] = useState<PreviewKind>("portal");
  const form = useRef<HTMLFormElement>(null);
  /** Set by a publish that went through, so the closing review sends focus to the status line. */
  const justPublished = useRef(false);

  // A colour typed but not yet one (or not the one stored) counts as a change, so Save answers it.
  const colorOff = typedColor(colorText) !== draft.color;
  const dirty = changesBetween(saved, draft).length > 0 || colorOff;
  const publishedKit = published ? kitOf(published) : null;
  const toPublish = publishedKit ? changesBetween(publishedKit, draft) : FIELDS;
  const publishable = !publishedKit || toPublish.length > 0;
  const tooLight = HEX.test(draft.color) && contrast(draft.color, "#ffffff") < MIN_CONTRAST;
  const suggestion = tooLight ? readableShade(draft.color) : null;
  const status = dirty
    ? "Unsaved changes"
    : !publishedKit
      ? "Not published yet"
      : publishable
        ? "Draft saved, not published"
        : publishedLine(published!, timeZone);

  function clearError(field: BrandKitField) {
    setErrors((e) => {
      if (!(field in e)) return e;
      const next = { ...e };
      delete next[field];
      return next;
    });
  }
  function change<F extends BrandKitField>(field: F, value: BrandKit[F]) {
    setDraft((d) => ({ ...d, [field]: value }));
    clearError(field);
  }
  function applyColor(hex: string) {
    setColorText(hex);
    change("color", hex);
  }
  function typeColor(typed: string) {
    setColorText(typed);
    const hex = typedColor(typed);
    if (hex) change("color", hex);
  }
  /** The kit's refusals, plus the colour field's own when what it shows isn't a colour. */
  function checked(): ReturnType<typeof parseBrandKit> {
    const parsed = parseBrandKit(draft);
    if (!colorOff) return parsed;
    return { ok: false, errors: { ...(parsed.ok ? {} : parsed.errors), color: BAD_COLOR } };
  }
  function showErrors(next: Errors) {
    setErrors(next);
    const first = FIELDS.find((f) => next[f]);
    if (first) form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
  }
  function refused(r: BrandRefusal) {
    if ("errors" in r && r.errors) {
      setFailure(null);
      showErrors(r.errors);
    } else setFailure(r.message);
  }

  async function save() {
    const parsed = checked();
    if (!parsed.ok) return showErrors(parsed.errors);
    setBusy("save");
    setFailure(null);
    try {
      const r = await saveBrandDraft({ kit: parsed.kit, seen: saved });
      if (r.ok) {
        setSaved(r.kit);
        setDraft(r.kit);
        setColorText(r.kit.color);
        notify("Draft saved");
      } else refused(r);
    } catch {
      setFailure("Couldn't save the brand. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function review() {
    const parsed = checked();
    if (!parsed.ok) return showErrors(parsed.errors);
    setFailure(null);
    setReviewing(true);
  }

  async function publish() {
    const parsed = checked();
    if (!parsed.ok) {
      setReviewing(false);
      return showErrors(parsed.errors);
    }
    setBusy("publish");
    try {
      const r = await publishBrandKit({ kit: parsed.kit, seen: saved });
      setReviewing(false);
      if (r.ok) {
        // What the server published: this page's changes merged into the saved draft.
        justPublished.current = true;
        setSaved(r.kit);
        setDraft(r.kit);
        setColorText(r.kit.color);
        notify("Brand published");
      } else refused(r);
    } catch {
      setReviewing(false);
      setFailure("Couldn't publish the brand. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function upload(field: LogoField, file: File) {
    if (file.size > BRAND_LOGO_MAX_BYTES) {
      setErrors((e) => ({ ...e, [field]: "Logos can be at most 512 KB. Export a smaller PNG, or an SVG." }));
      return;
    }
    const form = new FormData();
    form.set("variant", field === "logoLight" ? "light" : "dark");
    form.set("file", file);
    setUploading(field);
    clearError(field);
    try {
      const r = await uploadBrandLogo(form);
      if (r.ok) {
        // Stored with the draft already: the saved copy moves with it.
        setDraft((d) => ({ ...d, [field]: r.id }));
        setSaved((s) => ({ ...s, [field]: r.id }));
      } else if ("errors" in r && r.errors) refused(r);
      else if (r.reason === "forbidden" || r.reason === "failed") setFailure(r.message);
      else setErrors((e) => ({ ...e, [field]: r.message }));
    } catch {
      setErrors((e) => ({ ...e, [field]: "Couldn't upload the logo. Try again." }));
    } finally {
      setUploading(null);
    }
  }

  const shades = brandShades(HEX.test(draft.color) ? draft.color : saved.color);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
      <form
        ref={form}
        noValidate
        className="flex min-w-0 flex-col gap-8"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {failure ? <Callout tone="danger">{failure}</Callout> : null}

        <Section title="Logo" description="A PNG or SVG, up to 512 KB. Spector sizes it and keeps space around it.">
          <div className="grid gap-4 sm:grid-cols-2">
            <LogoTile
              field="logoLight"
              label="Logo for light backgrounds"
              hint="Emails, invoices and white pages."
              id={draft.logoLight}
              uploading={uploading === "logoLight"}
              error={errors.logoLight}
              onFile={(f) => void upload("logoLight", f)}
              onRemove={() => change("logoLight", null)}
            />
            <LogoTile
              field="logoDark"
              label="Logo for dark backgrounds"
              hint="The portal's header, in your brand colour."
              id={draft.logoDark}
              background={shades.base}
              uploading={uploading === "logoDark"}
              error={errors.logoDark}
              onFile={(f) => void upload("logoDark", f)}
              onRemove={() => change("logoDark", null)}
            />
          </div>
        </Section>

        <Section title="Colour and font" description="Buttons, links and highlights take your colour. Spacing and layout stay Spector's.">
          <div className="flex flex-col gap-3">
            <Field
              label="Brand colour"
              hint={tooLight || !HEX.test(draft.color) ? undefined : `${contrast(draft.color, "#ffffff").toFixed(1)}:1 on white`}
              error={errors.color && !tooLight ? errors.color : undefined}
            >
              {(ids) => (
                <div className="flex items-center gap-2">
                  <Input
                    id={ids.id}
                    data-field="color"
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid || tooLight}
                    value={colorText}
                    spellCheck={false}
                    autoComplete="off"
                    className="w-32 font-mono"
                    onChange={(e) => typeColor(e.target.value)}
                    onBlur={() => {
                      if (typedColor(colorText)) setColorText(draft.color);
                      else setErrors((e) => ({ ...e, color: BAD_COLOR }));
                    }}
                  />
                  <input
                    type="color"
                    aria-label="Pick the brand colour"
                    value={HEX.test(draft.color) ? draft.color : saved.color}
                    onChange={(e) => applyColor(e.target.value.toLowerCase())}
                    className="size-8 cursor-pointer rounded-md border border-line bg-card p-0.5"
                  />
                  <span aria-hidden className="ml-1 flex gap-1">
                    {[shades.base, shades.hover, shades.soft].map((c, i) => (
                      <span key={i} className="size-5 rounded-sm border border-line" style={{ background: c }} />
                    ))}
                  </span>
                </div>
              )}
            </Field>
            {suggestion ? (
              <Callout
                tone="warn"
                title="This colour is too light to read on white"
                action={
                  <Button type="button" size="sm" variant="secondary" onClick={() => applyColor(suggestion)}>
                    Use {suggestion}
                  </Button>
                }
              >
                Buttons and links need {MIN_CONTRAST}:1 contrast. The nearest shade that reads is {suggestion}.
              </Callout>
            ) : null}
            <FontChoice value={draft.font} onChange={(f) => change("font", f)} />
          </div>
        </Section>

        <Section title="Portal" description="Where clients sign in to see their agreements, and what you tell them about their matters.">
          <Field
            label="Portal address"
            error={errors.portalAddress}
            hint={
              published && draft.portalAddress && draft.portalAddress !== published.portalAddress
                ? `Clients will sign in at ${portalDomain}/portal/${draft.portalAddress}. Once you publish, the old address stops working, and so do the intake form's link and any portal links you've passed on.`
                : `Clients sign in at ${portalDomain}/portal/${draft.portalAddress || "your-firm"} once it's published. Your intake form is at the same address.`
            }
          >
            {(ids) => (
              <Input
                id={ids.id}
                data-field="portalAddress"
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={draft.portalAddress}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => change("portalAddress", asAddress(e.target.value))}
              />
            )}
          </Field>
        </Section>

        <Section title="Email" description="Emails to clients come from this name. Sending starts when Spector is hosted.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Sender name" error={errors.senderName}>
              {(ids) => (
                <Input
                  id={ids.id}
                  data-field="senderName"
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={draft.senderName}
                  maxLength={120}
                  onChange={(e) => change("senderName", e.target.value)}
                />
              )}
            </Field>
            <Field label="Reply-to address" optional error={errors.replyTo} hint="Leave empty to use the sender's own address.">
              {(ids) => (
                <Input
                  id={ids.id}
                  data-field="replyTo"
                  type="email"
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={draft.replyTo}
                  placeholder="office@yourfirm.example"
                  onChange={(e) => change("replyTo", e.target.value)}
                />
              )}
            </Field>
          </div>
        </Section>

        <Section title="Footer" description="Under every page, email and invoice, with a small “Powered by Spector”.">
          <div className="flex flex-col gap-4">
            <Field label="Contact details" optional error={errors.footerContact} hint="Up to 4 lines: address, phone, email.">
              {(ids) => (
                <Textarea
                  id={ids.id}
                  data-field="footerContact"
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  rows={3}
                  value={draft.footerContact}
                  onChange={(e) => change("footerContact", e.target.value)}
                />
              )}
            </Field>
            <Field label="Privacy notice link" optional error={errors.privacyUrl}>
              {(ids) => (
                <Input
                  id={ids.id}
                  data-field="privacyUrl"
                  type="url"
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={draft.privacyUrl}
                  placeholder="https://"
                  onChange={(e) => change("privacyUrl", e.target.value)}
                />
              )}
            </Field>
          </div>
        </Section>

        <div className="sticky bottom-0 z-10 -mx-2 flex items-center gap-3 border-t border-line bg-paper/95 px-2 py-3 backdrop-blur-sm max-sm:flex-wrap">
          <p role="status" tabIndex={-1} className="mr-auto text-sm text-muted outline-none">
            {status}
          </p>
          <Button type="submit" variant="secondary" disabled={!dirty || busy !== null} loading={busy === "save"}>
            Save draft
          </Button>
          <Button type="button" variant="primary" data-action="review" disabled={!publishable || busy !== null} onClick={review}>
            Review and publish
          </Button>
        </div>
      </form>

      <aside aria-label="Brand preview" className="flex flex-col gap-3 lg:sticky lg:top-6 lg:self-start">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-ink">Preview</h2>
          <Segmented
            aria-label="Preview"
            size="sm"
            value={previewKind}
            onValueChange={setPreviewKind}
            options={KINDS.map((k) => ({ value: k, label: PREVIEW_LABELS[k] }))}
          />
        </div>
        <BrandPreview kind={previewKind} kit={draft} firmName={firmName} portalDomain={portalDomain} />
        <p className="text-xs text-muted">Live as you edit. Clients see it once you publish.</p>
      </aside>

      <Dialog
        open={reviewing}
        onOpenChange={(open) => busy === null && setReviewing(open)}
        onCloseAutoFocus={(e) => {
          // Opened from state, not a trigger, so Radix has nowhere to return focus. Back to the button; after a
          // publish, to the line that says so, since the button turns off once the page refreshes.
          e.preventDefault();
          const target = justPublished.current ? '[role="status"]' : '[data-action="review"]';
          justPublished.current = false;
          form.current?.querySelector<HTMLElement>(target)?.focus();
        }}
        width={1180}
        title="Review your brand"
        description="This is how clients will see the portal, emails and invoices. Publishing replaces what they see now."
        footer={
          <>
            <p className="mr-auto text-sm text-muted">
              {publishedKit
                ? `Changes: ${listWords(toPublish.map((f) => FIELD_WORDS[f]))}`
                : "The firm's first brand: clients will see it everywhere."}
            </p>
            <Button type="button" variant="secondary" disabled={busy !== null} onClick={() => setReviewing(false)}>
              Keep editing
            </Button>
            <Button type="button" variant="primary" loading={busy === "publish"} onClick={() => void publish()}>
              Publish brand
            </Button>
          </>
        }
      >
        <div className="grid gap-4 md:grid-cols-3">
          {KINDS.map((k) => (
            <BrandPreview key={k} kind={k} kit={draft} firmName={firmName} portalDomain={portalDomain} />
          ))}
        </div>
      </Dialog>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-sm text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

function FontChoice({ value, onChange }: { value: string; onChange: (font: BrandKit["font"]) => void }) {
  const name = useId();
  return (
    <fieldset className={BRAND_FONT_VARIABLES}>
      <legend className="text-sm font-medium text-ink">Font</legend>
      <p className="mt-0.5 text-xs text-muted">For headings and text on every page clients see.</p>
      <div className="mt-2 grid grid-cols-3 gap-2 max-sm:grid-cols-2">
        {BRAND_FONTS.map((f, i) => {
          const id = `${name}-${f.id}`;
          return (
            <div key={f.id} className="relative">
              <input
                id={id}
                data-field={i === 0 ? "font" : undefined}
                type="radio"
                name={name}
                value={f.id}
                checked={value === f.id}
                onChange={() => onChange(f.id)}
                className="peer sr-only"
              />
              <label
                htmlFor={id}
                className="block h-full cursor-pointer rounded-md border border-line bg-card px-3 py-2.5 transition-colors duration-[var(--dur-fast)] hover:border-line-strong peer-checked:border-cta peer-checked:bg-cta-soft/60 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-cta"
              >
                <span className="block text-sm font-medium text-ink" style={{ fontFamily: brandFontStack(f.id) }}>
                  {f.label}
                </span>
                <span className="block text-xs text-muted">
                  {f.kind === "serif" ? "Serif" : "Sans serif"}
                  {f.id === "instrument_sans" ? ", Spector's own" : ""}
                </span>
                <span aria-hidden className="mt-2 block text-[26px] leading-none text-ink" style={{ fontFamily: brandFontStack(f.id) }}>
                  Aa
                </span>
              </label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function LogoTile({
  field,
  label,
  hint,
  id,
  background,
  uploading,
  error,
  onFile,
  onRemove,
}: {
  field: LogoField;
  label: string;
  hint: string;
  id: string | null;
  /** The tile's ground: the brand colour for the dark logo. Absent, it is white in either theme,
   * because the light logo goes on white pages. */
  background?: string;
  uploading: boolean;
  error?: string;
  onFile: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const errorId = useId();
  const variant = field === "logoLight" ? "light" : "dark";
  const what = label.charAt(0).toLowerCase() + label.slice(1);
  return (
    <div className="flex flex-col">
      <p className="text-sm font-medium text-ink">{label}</p>
      <p className="text-xs text-muted">{hint}</p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
        style={{ background: background ?? "#ffffff" }}
        className={clsx(
          "mt-2 flex h-24 items-center justify-center rounded-md border border-dashed px-4 transition-shadow duration-[var(--dur-fast)]",
          over ? "border-cta shadow-[0_0_0_3px_var(--cta-soft)]" : error ? "border-danger" : "border-line-strong",
        )}
      >
        {uploading ? (
          <Spinner />
        ) : id ? (
          // eslint-disable-next-line @next/next/no-img-element -- a stored logo of any size; next/image would resize it
          <img src={`/api/brand/assets/${id}`} alt={label} className="max-h-12 max-w-[80%] object-contain" />
        ) : (
          <span className={clsx("text-xs", background ? "text-white/90" : "text-[#5c6370]")}>Drop a PNG or SVG here</span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          data-field={field}
          disabled={uploading}
          aria-describedby={error ? errorId : undefined}
          onClick={() => input.current?.click()}
        >
          {id ? "Replace" : "Choose file"}
          <span className="sr-only"> {what}</span>
        </Button>
        {id ? (
          <Button type="button" size="sm" variant="ghost" disabled={uploading} onClick={onRemove}>
            Remove<span className="sr-only"> {what}</span>
          </Button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/svg+xml"
        data-logo={variant}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
      {error ? (
        <p id={errorId} className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
