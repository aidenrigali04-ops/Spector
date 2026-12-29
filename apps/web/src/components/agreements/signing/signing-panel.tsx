"use client";

import { formatMoney } from "@spector/core";
import { FIELD_INFO, RECIPIENT_COLORS, type AgreementField } from "@spector/core/agreements";
import { clsx } from "clsx";
import { CalendarCheck, Check, ChevronRight } from "lucide-react";
import { useState, type Ref } from "react";
import { dueAfterSigning, type SigningRetainer } from "@/lib/agreement-retainers";
import { formatDay } from "@/lib/billing";
import type { SigningRecipient, SigningView } from "@/server/agreements/signing";
import { Avatar, Checkbox } from "../../ui";

/*
 * The signing page's panel (a dock at the bottom on a phone): who sent it, the signer's own steps, what signing
 * electronically means, and who else signs. One blue button, in the same place throughout, names the next step.
 */

/** The panel's main button: as wide as the panel, tall enough for a thumb on a phone. */
export const PANEL_BUTTON = "w-full min-h-12 lg:min-h-10";

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const heading = "text-[11px] font-semibold tracking-[0.04em] text-muted uppercase";

/** What the blue button says when this field is next. A short label names it; a long one would run past the button. */
export function stepName(f: Pick<AgreementField, "kind" | "label" | "choices">): string {
  const named = f.label && f.label.length <= 22 ? f.label : null;
  switch (f.kind) {
    case "signature":
      return "Add your signature";
    case "initials":
      return "Add your initials";
    case "checkbox":
      return "Go to the box to tick";
    case "dropdown":
      // Without choices it's a line they type.
      if (f.choices) return named ? `Choose: ${named}` : "Go to the next choice";
  }
  return named ? `Fill in: ${named}` : "Go to the next box";
}

export const fieldName = (f: Pick<AgreementField, "kind" | "label">) => f.label ?? FIELD_INFO[f.kind].label;

/** Who sent it and what for, with their message. A long message folds on a phone, where the letter needs the room. */
export function PanelIntro({ view, inSpector, approving }: { view: SigningView; inSpector: boolean; approving: boolean }) {
  const { agreement: a, firm, me } = view;
  const [all, setAll] = useState(false);
  if (inSpector) {
    const mine = view.recipients.find((r) => r.id === me.id)?.signing_order ?? 0;
    const next = view.recipients.filter(
      (r) => (r.role === "signer" || r.role === "approver") && r.id !== me.id && r.status === "pending" && r.signing_order > mine,
    );
    return (
      <div>
        <p className="text-sm font-semibold text-ink">
          {approving ? "Approve" : "Sign"} {a.title} for {firm.name}.
        </p>
        {next.length > 0 ? (
          <p className="mt-1 text-sm text-ink-2">
            {next.map((r) => r.name).join(" and ")} {next.length === 1 ? "gets the link" : "get their links"} once you have.
          </p>
        ) : null}
      </div>
    );
  }
  const from = view.sender ?? firm.name;
  const long = (a.message?.length ?? 0) > 120;
  return (
    <div className="flex gap-2.5">
      <Avatar name={from} size="md" className="mt-0.5" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">
          {from} sent you this to {approving ? "read and approve" : "read and sign"}.
        </p>
        {a.message ? (
          <>
            {/* Whole, it scrolls in its own box on a phone: the letter stays in view above it. */}
            <p
              className={clsx(
                "mt-1 text-sm leading-relaxed whitespace-pre-line text-ink-2",
                long && (all ? "max-lg:max-h-[28dvh] max-lg:overflow-y-auto" : "max-lg:line-clamp-2"),
              )}
            >
              {a.message}
            </p>
            {long ? (
              <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="min-h-8 text-sm font-medium text-cta hover:underline lg:hidden">
                {all ? "Show less" : "Show the whole message"}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** What the client is asked to pay once everyone has signed: before they sign, that it's coming; after, where it stands. */
export function RetainerNote({ retainer: r, view, className }: { retainer: SigningRetainer; view: SigningView; className?: string }) {
  const firm = view.firm.name;
  const money = formatMoney(r.amountCents);
  const held = `It goes into ${firm}'s trust account, and stays yours until the firm earns it.`;
  const { request } = r;
  const said = !request
    ? { title: `A ${money} retainer`, text: `Once everyone has signed, ${firm} asks you for it, ${dueAfterSigning(r.dueInDays)}. ${held}` }
    : request.status === "canceled"
      ? null
      : request.status === "paid"
        ? { title: `Your ${money} retainer is paid`, text: held }
        : request.leftCents === 0
          ? { title: `Your ${money} retainer is on its way`, text: "The bank transfer takes a few days to arrive. There's nothing more to do." }
          : {
              title: `${request.leftCents < r.amountCents ? `${formatMoney(request.leftCents)} of your ${money} retainer` : `Your ${money} retainer`} is due ${formatDay(request.dueOn)}`,
              text: view.host ? `${firstName(view.host.name)} can give you the link to pay it. ${held}` : held,
            };
  if (!said) return null;
  return (
    <section aria-label="Retainer" className={clsx("rounded-md border border-line bg-surface px-3 py-2.5", className)}>
      <h2 className="text-sm font-semibold text-ink">{said.title}</h2>
      <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{said.text}</p>
    </section>
  );
}

/** Each field they fill, in the letter's order, with where it is; pressing one goes there. */
export function YourPart({
  fields,
  places,
  isDone,
  nextId,
  auto,
  color,
  onGo,
}: {
  fields: AgreementField[];
  places: Record<string, string | null>;
  isDone: (f: AgreementField) => boolean;
  /** The next required one, once they've started. */
  nextId: string | null;
  /** What fills itself in when they finish. */
  auto: AgreementField[];
  color: (typeof RECIPIENT_COLORS)[number];
  onGo: (id: string) => void;
}) {
  const required = fields.filter((f) => f.required);
  const self = [...new Set(auto.map((f) => f.kind))].map((k) => (k === "date" ? "the date" : k === "name" ? "your name" : "your email"));
  if (fields.length === 0 && self.length === 0) return null;
  return (
    <section aria-label="Your part">
      <div className="flex items-baseline justify-between">
        <h2 className={heading}>Your part</h2>
        {required.length > 0 ? (
          <p className="text-xs text-muted tabular-nums">
            {required.filter(isDone).length} of {required.length} done
          </p>
        ) : null}
      </div>
      <ol className="mt-1.5 -ml-1.5 flex flex-col">
        {fields.map((f, i) => {
          const done = isDone(f);
          const next = f.id === nextId;
          return (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onGo(f.id)}
                className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-cta focus-visible:outline-none"
              >
                <span
                  aria-hidden
                  className={clsx(
                    "flex size-5.5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                    done ? "bg-ok-soft text-ok" : next ? "border-2" : "border",
                  )}
                  style={done ? undefined : { borderColor: color.edge, color: next ? color.ink : undefined, background: next ? color.fill : undefined }}
                >
                  {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">
                    {fieldName(f)}
                    {f.required ? null : <span className="font-normal text-muted"> (optional)</span>}
                  </span>
                  {places[f.id] ? <span className="block truncate text-xs text-muted">{places[f.id]}</span> : null}
                </span>
                <span className="sr-only">{done ? "Done" : next ? "Next" : "Not done yet"}</span>
              </button>
            </li>
          );
        })}
        {self.length > 0 ? (
          <li className="flex items-center gap-2.5 px-1.5 py-1.5">
            <CalendarCheck aria-hidden className="mx-[3px] size-4 shrink-0 text-icon" />
            <span className="text-xs text-muted">
              {capital(listed(self))} {self.length === 1 ? "fills itself" : "fill themselves"} in when you finish.
            </span>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const listed = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
 * Agreeing to sign electronically (ESIGN): what it means, then the box. The words are the agreement's record of
 * consent, so they change only with a lawyer's say; here they're one to a line. Someone at the firm has agreed to
 * them many times over: theirs fold away, and the box stays.
 */
export function Consent({
  firm,
  consent,
  onConsent,
  missed,
  folded = false,
  boxRef,
}: {
  firm: string;
  consent: boolean;
  onConsent: (v: boolean) => void;
  /** They pressed the button before ticking the box. */
  missed: boolean;
  folded?: boolean;
  boxRef?: Ref<HTMLButtonElement>;
}) {
  const points = (
    <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-ink-2">
      <li>Your electronic signature binds you as a handwritten one would.</li>
      <li>You can ask {firm} for a paper copy to sign instead.</li>
      <li>You can withdraw this consent before you finish by declining.</li>
      <li>You need a device that opens this page to read and keep a copy: print it or save it as a PDF from this page.</li>
    </ul>
  );
  return (
    <div className="flex flex-col gap-3">
      {folded ? (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" />
            What signing electronically means
          </summary>
          <div className="mt-2">{points}</div>
        </details>
      ) : (
        <section aria-label="Signing electronically">
          <h2 className={clsx(heading, "mb-1.5")}>Signing electronically</h2>
          {points}
        </section>
      )}
      <label className={clsx("flex items-start gap-2.5 rounded-md text-sm text-ink max-lg:min-h-11", missed && !consent && "ring-2 ring-danger ring-offset-4 ring-offset-paper")}>
        <Checkbox
          ref={boxRef}
          checked={consent}
          onCheckedChange={(c) => onConsent(c === true)}
          aria-invalid={missed && !consent ? true : undefined}
          className="mt-0.5 max-lg:size-5"
        />
        <span>I agree to use electronic records and signatures for this agreement.</span>
      </label>
    </div>
  );
}

/** Where one of the others stands, in a word or two. */
function partyState(r: SigningRecipient, view: SigningView): { text: string; done: boolean } {
  const { agreement: a, me, firm } = view;
  const day = r.completed_at
    ? ` ${new Date(r.completed_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: firm.timezone })}`
    : "";
  if (r.status === "signed") return { text: `Signed${day}`, done: true };
  if (r.status === "approved") return { text: `Approved${day}`, done: true };
  if (r.status === "declined") return { text: "Declined", done: false };
  const not = r.role === "approver" ? "Not approved" : "Not signed";
  if (a.status !== "sent" && a.status !== "viewed") return { text: not, done: false };
  if (r.id === me.id) return { text: me.turn ? "Your turn" : "Not your turn yet", done: false };
  const mine = view.recipients.find((x) => x.id === me.id)?.signing_order ?? 0;
  if (a.signing_order && r.status === "pending" && r.signing_order > mine) return { text: "After you", done: false };
  return { text: `${not} yet`, done: false };
}

/** Everyone who signs, when it's more than the reader, with where each stands. */
export function Signers({ view }: { view: SigningView }) {
  const parties = view.recipients.filter((r) => r.role === "signer" || r.role === "approver");
  if (parties.length < 2) return null;
  return (
    <section aria-label="Signers">
      <h2 className={heading}>Signers</h2>
      <ul className="mt-1.5 flex flex-col gap-1">
        {parties.map((r) => {
          const state = partyState(r, view);
          return (
            <li key={r.id} className="flex items-center gap-2 text-sm">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: RECIPIENT_COLORS[r.color % RECIPIENT_COLORS.length]!.edge }} />
              <span className="min-w-0 flex-1 truncate text-ink">
                {r.name}
                {r.id === view.me.id ? " (you)" : ""}
              </span>
              <span className={clsx("shrink-0 text-xs", state.done ? "text-ok" : "text-muted")}>{state.text}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
