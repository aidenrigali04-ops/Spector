"use client";

import {
  FIELD_INFO,
  fieldFilled,
  fieldsIn,
  fieldsToFill,
  RECIPIENT_COLORS,
  stampText,
  type SignatureValue,
  type SigningValues,
} from "@spector/core/agreements";
import { clsx } from "clsx";
import { ArrowDown, ChevronDown, ChevronLeft, Ellipsis, PenLine, Printer, ShieldCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { declineSigning, finishSigning, signingPageOpened } from "@/app/(paper)/(sign)/sign/[token]/actions";
import { scrollWithin } from "@/lib/scroll-within";
import type { SigningView } from "@/server/agreements/signing";
import { Button, Callout, Checkbox, Dialog, Menu, MenuContent, MenuItem, MenuTrigger, Skeleton, Textarea } from "../../ui";
import { AgreementBody, type BodyField, type BodyValue } from "../agreement-body";
import { roleName } from "../parties";
import { SignatureDialog } from "./signature-dialog";
import { signatureFont } from "./signature-style";

/*
 * The page a recipient signs on, as PandaDoc's: the agreement as it was sent, their own fields live in their colour,
 * everyone else's as boxes (or as signed). They agree to sign electronically first; then Next takes them field to
 * field and Finish signs. Date, name and email fill themselves when they finish. They can decline, saying why.
 */

type Values = SigningValues;

const never = () => () => {};

/** Today in the firm's time zone, read in the browser alone: the server renders before anyone signs. */
function useToday(timeZone: string): string | null {
  return useSyncExternalStore(
    never,
    () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone }),
    () => null,
  );
}

/**
 * `back` is the agreement's page in Spector, when someone at the firm opened it from there ("Sign now"): a way back
 * in the header, and back there, saying so, once they've signed.
 */
export function SigningPage({ token, view, back = null }: { token: string; view: SigningView; back?: string | null }) {
  const router = useRouter();
  const { agreement: a, me, firm } = view;
  const tz = firm.timezone;
  const today = useToday(tz);
  const open = a.status === "sent" || a.status === "viewed";
  const acting = me.status === "sent" || me.status === "viewed";
  const canAct = open && acting && me.turn && (me.role === "signer" || me.role === "approver");
  const color = RECIPIENT_COLORS[me.color % RECIPIENT_COLORS.length]!;

  const fields = useMemo(() => fieldsIn(a.content), [a.content]);
  const mine = useMemo(() => (me.role === "signer" ? fields.filter((f) => f.role === me.role_key) : []), [fields, me.role, me.role_key]);
  const toFill = useMemo(() => fieldsToFill(mine, me.role_key), [mine, me.role_key]);
  const roleLabels = useMemo(() => Object.fromEntries(fields.map((f) => [f.role, roleName(f.role)])), [fields]);
  const saved = useMemo(() => Object.fromEntries(view.values.map((v) => [v.field_id, v as BodyValue])), [view.values]);

  const [values, setValues] = useState<Values>({});
  const [consent, setConsent] = useState(false);
  const [started, setStarted] = useState(false);
  const [adopted, setAdopted] = useState<{ signature?: SignatureValue; initials?: SignatureValue }>({});
  const [adopting, setAdopting] = useState<BodyField | null>(null);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finishing, startFinish] = useTransition();

  // Opening the page is on the agreement's trail (the database keeps one line in ten minutes).
  useEffect(() => {
    void signingPageOpened(token);
  }, [token]);

  const required = toFill.filter((f) => f.required);
  const filled = required.filter((f) => fieldFilled(f.kind, values[f.id])).length;
  const next = toFill.find((f) => f.required && !fieldFilled(f.kind, values[f.id])) ?? null;
  const ready = canAct && started && consent && filled === required.length;

  const set = (id: string, v: SignatureValue | string | undefined) =>
    setValues((prev) => {
      const out = { ...prev };
      if (v === undefined) delete out[id];
      else out[id] = v;
      return out;
    });

  const goTo = (id: string | undefined) => {
    if (!id) return;
    const el = document.getElementById(`sign-field-${id}`);
    scrollWithin(el, { behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  };

  const start = () => {
    setStarted(true);
    // After the fields come alive, to the first one.
    requestAnimationFrame(() => goTo((next ?? toFill[0])?.id));
  };

  const sign = (f: BodyField) => {
    const kind = f.kind as "signature" | "initials";
    const have = adopted[kind];
    if (have && !values[f.id]) set(f.id, have);
    else setAdopting(f);
  };

  const finish = () => {
    setError(null);
    startFinish(async () => {
      const r = await finishSigning(token, values, consent);
      if (!r.ok) {
        // The access code entered here has run out (or was changed): the page asks for it again (and what was filled
        // in is filled again after).
        if (r.error === "locked") {
          router.refresh();
          return;
        }
        setError(r.message);
        return;
      }
      if (back) router.push(`${back}?signed=1`);
      else router.refresh();
    });
  };

  const renderField = (f: BodyField): React.ReactNode => {
    if (!canAct || me.role !== "signer" || f.role !== me.role_key) return null;
    const id = `sign-field-${f.id}`;
    const label = f.label ?? FIELD_INFO[f.kind].label;
    const live = started;
    const box = { background: color.fill, borderColor: color.edge, color: color.ink };
    if (f.kind === "signature" || f.kind === "initials") {
      const v = values[f.id] as SignatureValue | undefined;
      return (
        <button
          id={id}
          type="button"
          disabled={!live}
          onClick={() => sign(f)}
          aria-label={v ? `${label}: signed. Change it` : `${label}${f.required ? "" : " (optional)"}: ${f.kind === "initials" ? "initial" : "sign"} here`}
          className={clsx(
            "my-1 inline-flex items-center justify-center gap-1.5 rounded-sm border-2 px-3 align-middle text-xs font-semibold transition-shadow focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
            f.kind === "initials" ? "h-12 min-w-[96px]" : "h-14 min-w-[220px]",
            v ? "border-solid bg-paper" : "border-dashed",
            live && !v && "hover:shadow-md",
          )}
          style={v ? { borderColor: color.edge } : box}
        >
          {v ? (
            v.method !== "typed" ? (
              // A data URL drawn or uploaded on the page: nothing for next/image to optimise.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={v.image} alt="" className="signature-ink h-10 w-auto" />
            ) : (
              <span className={clsx(signatureFont(v.style), "text-[26px] leading-none text-ink")}>{v.text}</span>
            )
          ) : (
            <>
              <PenLine aria-hidden className="size-4" />
              {f.kind === "initials" ? "Initial" : "Sign"}
              {f.required ? null : <span className="font-normal opacity-70">(optional)</span>}
            </>
          )}
        </button>
      );
    }
    if (f.kind === "checkbox") {
      return (
        <span className="my-1 inline-flex items-center gap-1.5 align-middle">
          <Checkbox
            id={id}
            disabled={!live}
            checked={values[f.id] === "true"}
            onCheckedChange={(c) => set(f.id, c === true ? "true" : "false")}
            aria-label={`${label}${f.required ? ", required" : ""}`}
            style={{ borderColor: color.edge }}
          />
          {f.label ? <span className="text-ink">{f.label}</span> : null}
        </span>
      );
    }
    if (f.kind === "date" || f.kind === "name" || f.kind === "email") {
      const shown = f.kind === "name" ? me.name : f.kind === "email" ? me.email : (today ?? label);
      return (
        <span
          title={`${label}: filled in when you finish`}
          className="my-1 inline-block min-w-[120px] rounded-sm border border-dashed px-2 align-middle"
          style={{ borderColor: color.edge, background: color.fill, color: color.ink }}
        >
          {shown}
        </span>
      );
    }
    if (f.kind === "dropdown" && f.choices) {
      const chosen = typeof values[f.id] === "string" ? (values[f.id] as string) : "";
      return (
        <span className="relative my-1 inline-block align-middle">
          <select
            id={id}
            disabled={!live}
            value={chosen}
            onChange={(e) => set(f.id, e.target.value || undefined)}
            aria-label={`${label}${f.required ? ", required" : ""}`}
            className={clsx(
              "h-8 min-w-[180px] appearance-none rounded-sm border py-0 pr-8 pl-2 text-[14px] focus-visible:ring-2 focus-visible:outline-none disabled:opacity-80",
              chosen ? "text-ink" : "",
            )}
            style={box}
          >
            {/* Until they choose, the label asks; optional ones can go back to no choice. */}
            <option value="" disabled={f.required}>
              {label}
            </option>
            {f.choices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2" style={{ color: color.ink }} />
        </span>
      );
    }
    // A line they type (and a dropdown with no choices: an answer they type).
    return (
      <input
        id={id}
        disabled={!live}
        value={typeof values[f.id] === "string" ? (values[f.id] as string) : ""}
        onChange={(e) => set(f.id, e.target.value || undefined)}
        maxLength={1000}
        placeholder={label}
        aria-label={`${label}${f.required ? ", required" : ""}`}
        className="my-1 h-8 min-w-[180px] rounded-sm border px-2 align-middle text-[14px] text-ink placeholder:opacity-70 focus-visible:ring-2 focus-visible:outline-none disabled:opacity-80"
        style={box}
      />
    );
  };

  const approving = me.role === "approver";
  const signedOrApproved = me.status === "signed" || me.status === "approved";
  const waitingFor = view.recipients.find((r) => (r.role === "signer" || r.role === "approver") && r.status !== "signed" && r.status !== "approved" && r.signing_order < (view.recipients.find((x) => x.id === me.id)?.signing_order ?? 0));

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 md:px-6">
          {back ? (
            <>
              <Link href={back} className="inline-flex shrink-0 items-center gap-1 text-sm text-muted hover:text-ink">
                <ChevronLeft aria-hidden className="size-4" />
                Back to the agreement
              </Link>
              <span aria-hidden className="h-5 w-px bg-line" />
            </>
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
              <span className="truncate">{firm.name}</span>
              {view.host ? (
                <span className="shrink-0 rounded-full bg-cta-soft px-2 py-0.5 text-xs font-medium text-cta-ink">In person with {view.host.name}</span>
              ) : null}
            </p>
            <h1 className="truncate text-xs text-muted">{a.title}</h1>
          </div>
          {canAct && started && !approving ? (
            <p className="text-xs text-muted tabular-nums" aria-live="polite">
              {filled} of {required.length} required {required.length === 1 ? "field" : "fields"}
            </p>
          ) : null}
          {canAct && started && next ? (
            <Button variant="secondary" onClick={() => goTo(next.id)}>
              <ArrowDown aria-hidden />
              Next field
            </Button>
          ) : null}
          {canAct ? (
            started ? (
              <Button variant="primary" disabled={!ready} loading={finishing} onClick={finish}>
                {approving ? "Approve" : "Finish"}
              </Button>
            ) : null
          ) : null}
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" aria-label="More">
                <Ellipsis aria-hidden />
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem onSelect={() => window.print()}>
                <Printer aria-hidden />
                Print or save a copy
              </MenuItem>
              {open && acting ? (
                <MenuItem destructive onSelect={() => setDeclining(true)}>
                  <XCircle aria-hidden />
                  Decline to sign
                </MenuItem>
              ) : null}
            </MenuContent>
          </Menu>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[960px] flex-1 px-3 py-6 md:px-6">
        <div className="mx-auto mb-4 flex max-w-[816px] flex-col gap-3 print:hidden">
          {error ? (
            <Callout tone="danger" title="Not signed yet">
              {error}
            </Callout>
          ) : null}
          {canAct && !started ? (
            <Intro
              view={view}
              inSpector={back !== null}
              approving={approving}
              consent={consent}
              onConsent={setConsent}
              onStart={start}
              onDecline={() => setDeclining(true)}
            />
          ) : null}
          {!canAct ? (
            <Standing view={view} signedOrApproved={signedOrApproved} waitingFor={waitingFor?.name ?? null} back={back} />
          ) : null}
        </div>

        <article
          aria-label={a.title}
          className="mx-auto max-w-[816px] rounded-sm bg-paper px-6 py-10 shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] sm:px-[72px] sm:py-[64px] print:shadow-none"
        >
          <AgreementBody
            doc={a.content}
            variables={a.variables}
            recipients={view.recipients}
            roleLabels={roleLabels}
            draft={false}
            timeZone={tz}
            values={saved}
            renderField={renderField}
          />
        </article>

        <footer className="mx-auto mt-6 flex max-w-[816px] flex-wrap items-center justify-between gap-2 text-[11px] text-faint">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck aria-hidden className="size-3.5" />
            Sent by {view.sender ?? firm.name} through Spector{a.sent_at ? ` · ${stampText(a.sent_at, tz)}` : ""}
          </span>
          {a.content_hash ? (
            <span className="font-mono break-all" title="SHA-256 of the agreement as sent">
              {a.status === "completed" ? "Signed copy" : "Sent copy"} {a.content_hash.slice(0, 16)}…
            </span>
          ) : null}
        </footer>
      </main>

      {adopting ? (
        <SignatureDialog
          key={`${adopting.kind}-${adopting.id}`}
          open
          kind={adopting.kind as "signature" | "initials"}
          name={me.name}
          ink={color.edge}
          current={(values[adopting.id] as SignatureValue | undefined) ?? adopted[adopting.kind as "signature" | "initials"]}
          onOpenChange={(o) => {
            if (!o) setAdopting(null);
          }}
          onAdopt={(v) => {
            const kind = adopting.kind as "signature" | "initials";
            setAdopted((prev) => ({ ...prev, [kind]: v }));
            // A changed signature changes every field it already signed.
            setValues((prev) => {
              const out = { ...prev, [adopting.id]: v };
              for (const f of toFill) if (f.kind === kind && out[f.id]) out[f.id] = v;
              return out;
            });
            setAdopting(null);
            const after = toFill.find((f) => f.required && f.id !== adopting.id && !fieldFilled(f.kind, values[f.id]));
            requestAnimationFrame(() => goTo(after?.id));
          }}
        />
      ) : null}
      {declining ? (
        <DeclineDialog
          token={token}
          firm={firm.name}
          onClose={(done) => {
            setDeclining(false);
            if (done) router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

/** Before signing: who sent it and why, who signs, and consent to sign electronically (ESIGN). */
function Intro({
  view,
  inSpector,
  approving,
  consent,
  onConsent,
  onStart,
  onDecline,
}: {
  view: SigningView;
  /** Someone at the firm, signing from Spector: it's theirs to sign, not something sent to them. */
  inSpector: boolean;
  approving: boolean;
  consent: boolean;
  onConsent: (v: boolean) => void;
  onStart: () => void;
  onDecline: () => void;
}) {
  const { agreement: a, firm, me } = view;
  const signers = view.recipients.filter((r) => r.role === "signer" || r.role === "approver");
  const myOrder = signers.find((r) => r.id === me.id)?.signing_order ?? 0;
  const next = signers.filter((r) => r.id !== me.id && r.status === "pending" && r.signing_order > myOrder);
  return (
    <section aria-label="Before you sign" className="rounded-lg border border-line bg-paper p-5 shadow-[0_1px_2px_rgb(14_20_34/0.06)]">
      <p className="text-base font-semibold text-ink">
        {inSpector
          ? `${approving ? "Approve" : "Sign"} ${a.title} for ${firm.name}.`
          : `${view.sender ?? firm.name} sent you ${a.title} to ${approving ? "review and approve" : "review and sign"}.`}
      </p>
      {inSpector && next.length > 0 ? (
        <p className="mt-1 text-sm text-ink-2">
          {next.map((r) => r.name).join(" and ")} {next.length === 1 ? "gets the link" : "get their links"} once you have.
        </p>
      ) : null}
      {a.message ? <p className="mt-2 border-l-2 border-line pl-3 text-sm whitespace-pre-line text-ink-2">{a.message}</p> : null}
      {signers.length > 1 ? (
        <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {signers.map((r, i) => (
            <li key={r.id} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full" style={{ background: RECIPIENT_COLORS[r.color % RECIPIENT_COLORS.length]!.edge }} />
              {a.signing_order ? `${i + 1}. ` : ""}
              {r.id === me.id ? `${r.name} (you)` : r.name}
              {r.status === "signed" || r.status === "approved" ? " · done" : ""}
            </li>
          ))}
        </ol>
      ) : null}
      <label className="mt-4 flex items-start gap-2.5 text-sm text-ink">
        <Checkbox checked={consent} onCheckedChange={(c) => onConsent(c === true)} className="mt-0.5" />
        <span>I agree to use electronic records and signatures for this agreement.</span>
      </label>
      <p className="mt-2 pl-6.5 text-xs leading-relaxed text-muted">
        Your electronic signature binds you as a handwritten one would. You can ask {firm.name} for a paper copy to sign instead,
        and you can withdraw this consent before you finish by declining. You need a device that opens this page to read
        and keep a copy: print it or save it as a PDF from the menu.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={!consent} onClick={onStart}>
          {approving ? "Review" : "Start signing"}
        </Button>
        <Button variant="ghost" onClick={onDecline}>
          Decline
        </Button>
        {a.expires_at ? (
          <span className="ml-auto text-xs text-muted">Open until {stampText(a.expires_at, firm.timezone)}</span>
        ) : null}
      </div>
    </section>
  );
}

/** Where the agreement stands when there's nothing (more) for this recipient to do. */
function Standing(props: { view: SigningView; signedOrApproved: boolean; waitingFor: string | null; back: string | null }) {
  const said = <StandingNote {...props} />;
  const host = props.view.host;
  // Signing in person, on the firm's device: once there's nothing more for them, it goes back to whoever is hosting.
  const back = props.back ?? (host ? `/agreements/${props.view.agreement.id}` : null);
  if (!back) return said;
  return (
    <div className="flex flex-col items-start gap-2">
      {said}
      {host ? <p className="text-sm font-medium text-ink">Please hand the device back to {host.name}.</p> : null}
      <Button variant="secondary" size="sm" asChild>
        <Link href={back}>
          <ChevronLeft aria-hidden />
          Back to the agreement
        </Link>
      </Button>
    </div>
  );
}

function StandingNote({
  view,
  signedOrApproved,
  waitingFor,
  back,
}: {
  view: SigningView;
  signedOrApproved: boolean;
  waitingFor: string | null;
  back: string | null;
}) {
  const { agreement: a, firm, me } = view;
  const tz = firm.timezone;
  const sender = view.sender ?? firm.name;
  const done = view.recipients.filter((r) => r.status === "signed" || r.status === "approved").length;
  const signers = view.recipients.filter((r) => r.role === "signer" || r.role === "approver").length;
  if (a.status === "completed") {
    return (
      <Callout tone="ok" title="Everyone has signed">
        Completed {a.completed_at ? stampText(a.completed_at, tz) : ""}. {firm.name} keeps the signed copy; print it or save it as a PDF
        from the menu to keep your own.
      </Callout>
    );
  }
  if (a.status === "declined") {
    const who = view.recipients.find((r) => r.status === "declined");
    return (
      <Callout tone="warn" title="This agreement was declined">
        {who ? (who.id === me.id ? "You declined it." : `${who.name} declined it.`) : "It was declined."} There&apos;s nothing to sign.{" "}
        {sender} has been told.
      </Callout>
    );
  }
  if (a.status === "expired") {
    return (
      <Callout tone="warn" title="This agreement has expired">
        It was open until {a.expires_at ? stampText(a.expires_at, tz) : "its end date"}. Ask {sender} to send it again.
      </Callout>
    );
  }
  if (a.status === "voided") {
    return (
      <Callout tone="warn" title="This agreement was withdrawn">
        {firm.name} withdrew it. There&apos;s nothing to sign.
      </Callout>
    );
  }
  if (signedOrApproved) {
    return (
      <Callout tone="ok" title={me.status === "approved" ? "You approved this agreement" : "You signed this agreement"}>
        {done} of {signers} done.{" "}
        {back ? "The signed copy is on the agreement's page once everyone has signed." : `${sender} will send you the finished copy once everyone has signed.`}
      </Callout>
    );
  }
  if (me.role === "cc") {
    return (
      <Callout tone="info" title="You're copied on this agreement">
        There&apos;s nothing for you to sign. You&apos;ll get the finished copy once everyone has signed.
      </Callout>
    );
  }
  if (!me.turn) {
    return (
      <Callout tone="info" title="Not your turn yet">
        {waitingFor ? `${waitingFor} signs first.` : "Someone signs before you."}{" "}
        {back ? "It shows as your turn in Agreements when it's yours." : "You'll get a message when it's yours."}
      </Callout>
    );
  }
  return null;
}

/** Declining, with the reason the firm reads. */
function DeclineDialog({ token, firm, onClose }: { token: string; firm: string; onClose: (done: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const submit = () =>
    start(async () => {
      const r = await declineSigning(token, reason);
      if (!r.ok) {
        // The access code entered here has run out: closing refreshes the page, which asks for it again.
        if (r.error === "locked") {
          onClose(true);
          return;
        }
        setError(r.message);
        return;
      }
      onClose(true);
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose(false);
      }}
      title="Decline to sign"
      description={`${firm} is told, with your reason. Nobody else can sign it after you decline.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!reason.trim()} loading={busy} onClick={submit}>
            Decline
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-1.5 text-sm text-ink">
        Why are you declining?
        <Textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} autoFocus invalid={!!error} />
      </label>
      {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
    </Dialog>
  );
}

export function SigningPageSkeleton() {
  return (
    <div aria-busy aria-label="Loading the agreement" className="flex flex-1 flex-col">
      <div className="border-b border-line bg-paper px-6 py-3">
        <Skeleton className="h-5 w-64" />
      </div>
      <div className="px-4 py-6">
        <Skeleton className="mx-auto mb-4 h-36 max-w-[816px]" />
        <Skeleton className="mx-auto h-[640px] max-w-[816px]" />
      </div>
    </div>
  );
}
