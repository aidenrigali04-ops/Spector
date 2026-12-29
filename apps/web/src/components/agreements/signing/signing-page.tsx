"use client";

import {
  FIELD_INFO,
  fieldFilled,
  fieldPlaces,
  fieldsIn,
  fieldsToFill,
  RECIPIENT_COLORS,
  stampText,
  type SignatureValue,
  type SigningValues,
} from "@spector/core/agreements";
import { clsx } from "clsx";
import { Check, ChevronDown, ChevronLeft, Ellipsis, PenLine, Printer, ShieldCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { finishSigning, signingPageOpened } from "@/app/(paper)/(sign)/sign/[token]/actions";
import type { SigningRetainer } from "@/lib/agreement-retainers";
import { scrollWithin } from "@/lib/scroll-within";
import type { SigningView } from "@/server/agreements/signing";
import { Button, Checkbox, Dialog, Menu, MenuContent, MenuItem, MenuTrigger, Skeleton } from "../../ui";
import { AgreementBody, type BodyField, type BodyValue } from "../agreement-body";
import { roleName } from "../parties";
import { DeclineDialog } from "./decline-dialog";
import { SignatureDialog } from "./signature-dialog";
import { signatureFont } from "./signature-style";
import { Consent, fieldName, PANEL_BUTTON, PanelIntro, RetainerNote, Signers, stepName, YourPart } from "./signing-panel";
import { PortalLink, StandingPanel, standingOf } from "./standing";

/*
 * The page a recipient signs on: the agreement as it was sent, right under the header, with their own fields live in
 * their colour and everyone else's as boxes (or as signed). Beside it (under it, on a phone) a panel holds what they
 * do here: agree to sign electronically, then each of their fields in turn, then finish. Its one blue button always
 * names the next step. Date, name and email fill themselves when they finish. They can decline, saying why.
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

/** Answers that mean the agreement has moved on since the page was read: the page is read again, and says how. */
const MOVED_ON = new Set(["locked", "closed", "done", "not_turn", "not_found"]);

const matches = (query: string) => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : null);

/**
 * `back` is the agreement's page in Spector, when someone at the firm opened it from there ("Sign now"): a way back
 * in the header, and back there, saying so, once they've signed. `portal` is the firm's client portal, when a client
 * opened it from there: a way back too, for them to take when they're done. `retainer` is what the client is asked to
 * pay once everyone has signed: said before they sign, and paid from here after.
 */
export function SigningPage({
  token,
  view,
  retainer = null,
  back = null,
  portal = null,
}: {
  token: string;
  view: SigningView;
  retainer?: SigningRetainer | null;
  back?: string | null;
  portal?: string | null;
}) {
  const router = useRouter();
  const { agreement: a, me, firm } = view;
  const tz = firm.timezone;
  const today = useToday(tz);
  const open = a.status === "sent" || a.status === "viewed";
  const acting = me.status === "sent" || me.status === "viewed";
  const canAct = open && acting && me.turn && (me.role === "signer" || me.role === "approver");
  const approving = me.role === "approver";
  const color = RECIPIENT_COLORS[me.color % RECIPIENT_COLORS.length]!;

  const fields = useMemo(() => fieldsIn(a.content), [a.content]);
  const places = useMemo(() => fieldPlaces(a.content, a.variables), [a.content, a.variables]);
  const mine = useMemo(() => (me.role === "signer" ? fields.filter((f) => f.role === me.role_key) : []), [fields, me.role, me.role_key]);
  const toFill = useMemo(() => fieldsToFill(mine, me.role_key), [mine, me.role_key]);
  const auto = useMemo(() => mine.filter((f) => FIELD_INFO[f.kind].autofill), [mine]);
  const roleLabels = useMemo(() => Object.fromEntries(fields.map((f) => [f.role, roleName(f.role)])), [fields]);
  const saved = useMemo(() => Object.fromEntries(view.values.map((v) => [v.field_id, v as BodyValue])), [view.values]);

  const [values, setValues] = useState<Values>({});
  const [consent, setConsent] = useState(false);
  // The button pressed before the box is ticked: it says so, and points at the box.
  const [missed, setMissed] = useState(false);
  // On a phone, what signing electronically means opens over the letter when they start.
  const [asking, setAsking] = useState(false);
  const [started, setStarted] = useState(false);
  const [adopted, setAdopted] = useState<{ signature?: SignatureValue; initials?: SignatureValue }>({});
  const [adopting, setAdopting] = useState<BodyField | null>(null);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finishing, startFinish] = useTransition();
  const sending = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const panelBox = useRef<HTMLButtonElement>(null);
  const dialogBox = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  // Where the page goes once the open dialog has closed. Sooner, and the dialog giving focus back would undo it.
  const then = useRef<(() => void) | null>(null);

  // Opening the page is on the agreement's trail (the database keeps one line in ten minutes).
  useEffect(() => {
    void signingPageOpened(token);
  }, [token]);

  const isDone = (f: { id: string; kind: BodyField["kind"] }) => fieldFilled(f.kind, values[f.id]);
  const required = toFill.filter((f) => f.required);
  const filled = required.filter(isDone).length;
  const next = required.find((f) => !isDone(f)) ?? null;
  const skipped = toFill.filter((f) => !f.required && !isDone(f)).length;

  // What they filled in is kept nowhere until they finish: leaving the page asks first.
  const unsaved = canAct && started && !finishing && Object.keys(values).length > 0;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  const set = (id: string, v: SignatureValue | string | undefined) =>
    setValues((prev) => {
      const out = { ...prev };
      if (v === undefined) delete out[id];
      else out[id] = v;
      return out;
    });

  const goTo = (id: string | undefined) => {
    // Nothing left to fill: to the button that finishes.
    if (!id) {
      action.current?.focus({ preventScroll: true });
      return;
    }
    const el = document.getElementById(`sign-field-${id}`);
    scrollWithin(el, { behavior: matches("(prefers-reduced-motion: reduce)") ? "auto" : "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  };

  const finish = () => {
    // A second Enter before the button has drawn itself as busy.
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startFinish(async () => {
      try {
        const r = await finishSigning(token, values, consent);
        if (r.ok && back) router.push(`${back}?signed=1`);
        // Signed here or in another tab, withdrawn, expired, or the access code ran out: the page read again says so.
        else if (r.ok || MOVED_ON.has(r.error)) router.refresh();
        else setError(r.message);
      } catch {
        // No connection, or Spector was updated under the open page. Nothing they filled in is lost.
        setError("That didn't go through. Check your connection and try again: what you filled in is still here.");
      } finally {
        sending.current = false;
      }
    });
  };

  /** A dialog has closed: on to what came of it, or back to where it was opened from. */
  const closed = (e: Event, opener: HTMLElement | null) => {
    e.preventDefault();
    const go = then.current;
    then.current = null;
    if (go) go();
    else opener?.focus({ preventScroll: true });
  };

  /** Agreed: an approver is done (the letter is open in front of them); a signer goes to their first field. */
  const agreed = () => {
    setMissed(false);
    if (approving) {
      finish();
      return;
    }
    setStarted(true);
    const first = () => goTo((next ?? toFill[0])?.id);
    // After the fields come alive.
    if (asking) then.current = first;
    else requestAnimationFrame(first);
  };

  const begin = () => {
    if (consent) {
      agreed();
      return;
    }
    // Where the panel has no room for it (a phone), the consent opens over the letter.
    if (matches("(min-width: 1024px)") === false) {
      setAsking(true);
      return;
    }
    setMissed(true);
    panelBox.current?.focus();
  };

  const sign = (f: BodyField) => {
    const kind = f.kind as "signature" | "initials";
    const have = adopted[kind];
    if (have && !values[f.id]) set(f.id, have);
    else setAdopting(f);
  };

  /** The blue button, once started: on to the next field, opening it when it's a signature. */
  const step = () => {
    if (!next) return;
    goTo(next.id);
    if (next.kind === "signature" || next.kind === "initials") sign(next);
  };

  const renderField = (f: BodyField): React.ReactNode => {
    if (!canAct || me.role !== "signer" || f.role !== me.role_key) return null;
    const own = fieldBox(f);
    const n = toFill.findIndex((x) => x.id === f.id);
    if (n < 0) return own;
    const isNext = started && next?.id === f.id;
    // A tab in the margin beside each of theirs while they read; once they've started, only beside the next.
    const tab = !started ? String(n + 1) : isNext ? "Next" : null;
    return (
      <>
        {tab ? (
          <span
            aria-hidden
            className="pointer-events-none absolute right-0 mt-2 flex h-6 min-w-9 items-center justify-center rounded-l-sm border border-r-0 px-2 text-xs font-semibold tabular-nums max-sm:hidden print:hidden"
            style={{ background: color.fill, borderColor: color.edge, color: color.ink }}
          >
            {tab}
          </span>
        ) : null}
        {own}
      </>
    );
  };

  const fieldBox = (f: BodyField): React.ReactNode => {
    const id = `sign-field-${f.id}`;
    const label = fieldName(f);
    const live = started;
    const isNext = live && next?.id === f.id;
    const box = { background: color.fill, borderColor: color.edge, color: color.ink };
    const ring = isNext && "ring-2 ring-offset-2 ring-offset-paper";
    // The next one's ring is in their colour, as the box is.
    const boxed = { ...box, "--tw-ring-color": color.edge } as React.CSSProperties;
    if (f.kind === "signature" || f.kind === "initials") {
      const v = values[f.id] as SignatureValue | undefined;
      return (
        <button
          id={id}
          type="button"
          // Before they've agreed, pressing their box starts, as the blue button does.
          onClick={() => (live ? sign(f) : begin())}
          aria-label={v ? `${label}: signed. Change it` : `${label}${f.required ? "" : " (optional)"}: ${f.kind === "initials" ? "initial" : "sign"} here`}
          className={clsx(
            "my-1 inline-flex max-w-full items-center justify-center gap-2 rounded-sm border-2 px-3 align-middle text-xs font-semibold transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
            f.kind === "initials" ? "h-12 min-w-[96px]" : "h-14 min-w-[220px]",
            v ? "border-solid bg-paper" : isNext ? "border-solid" : "border-dashed",
            ring,
          )}
          style={v ? ({ borderColor: color.edge, "--tw-ring-color": color.edge } as React.CSSProperties) : boxed}
        >
          {v ? (
            <>
              {v.method !== "typed" ? (
                // A data URL drawn or uploaded on the page: nothing for next/image to optimise.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.image} alt="" className="signature-ink h-10 w-auto" />
              ) : (
                <span className={clsx(signatureFont(v.style), "text-[26px] leading-none font-normal text-ink")}>{v.text}</span>
              )}
              <span className="ml-auto border-b border-line-strong text-xs font-medium text-muted print:hidden">Change</span>
            </>
          ) : (
            <>
              <PenLine aria-hidden className="size-4" />
              {f.kind === "initials" ? "Initial here" : "Sign here"}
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
            className={clsx("max-lg:size-6", ring)}
            style={{ borderColor: color.edge, "--tw-ring-color": color.edge } as React.CSSProperties}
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
              "h-11 min-w-[180px] appearance-none rounded-sm border py-0 pr-8 pl-2 text-[16px] focus-visible:ring-2 focus-visible:outline-none disabled:opacity-80 lg:h-8 lg:text-[14px]",
              ring,
            )}
            style={boxed}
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
        className={clsx(
          "my-1 h-11 min-w-[180px] rounded-sm border px-2 align-middle text-[16px] placeholder:opacity-70 focus-visible:ring-2 focus-visible:outline-none disabled:opacity-80 lg:h-8 lg:text-[14px]",
          ring,
        )}
        style={boxed}
      />
    );
  };

  const standing = standingOf(view, back !== null);
  const said = standing
    ? standing.title
    : !canAct || !started
      ? ""
      : next
        ? `${filled} of ${required.length} done. Next: ${fieldName(next)}.`
        : `${required.length > 0 ? "Everything is filled in." : "Nothing else is required."} Finish signing when you're ready.`;
  const sentBy = `sent by ${view.sender ?? firm.name}${a.sent_at ? `, ${stampDay(a.sent_at, tz)}` : ""}`;
  // Finished, the panel's own button prints: the header doesn't offer it twice.
  const printsBelow = a.status === "completed" && !back && !view.host;

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-paper print:hidden">
        <div className="flex h-14 items-center gap-3 px-4 lg:px-5">
          {back ? (
            <>
              <Link
                href={back}
                // Within Spector the browser doesn't ask: the page does.
                onNavigate={(e) => {
                  if (!unsaved) return;
                  e.preventDefault();
                  setLeaving(true);
                }}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm text-muted hover:text-ink"
              >
                <ChevronLeft aria-hidden className="size-4" />
                <span className="max-sm:sr-only">Back to the agreement</span>
              </Link>
              <span aria-hidden className="h-5 w-px bg-line max-sm:hidden" />
            </>
          ) : portal ? (
            <>
              <PortalLink href={portal} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm text-muted hover:text-ink" shortens />
              <span aria-hidden className="h-5 w-px bg-line max-sm:hidden" />
            </>
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
              <span className="truncate">{firm.name}</span>
              {view.host ? (
                <span className="shrink-0 rounded-full bg-cta-soft px-2 py-0.5 text-xs font-medium text-cta-ink">In person with {view.host.name}</span>
              ) : null}
            </p>
            <div className="flex min-w-0 text-xs text-muted">
              <h1 className="truncate">{a.title}</h1>
              <span className="shrink-0 max-sm:hidden">&nbsp;· {sentBy}</span>
            </div>
          </div>
          {printsBelow ? null : (
            <Button variant="secondary" className="max-lg:hidden" onClick={() => window.print()}>
              <Printer aria-hidden />
              Print or save a copy
            </Button>
          )}
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More" className="max-lg:size-11 lg:hidden">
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

      <div className="flex flex-1 flex-col lg:flex-row print:block">
        <main className="min-w-0 flex-1 px-2 py-3 sm:px-4 sm:py-6 lg:px-16">
          {/* Beside the letter it would push the box they tick to agree down under the button; on a phone the panel has it. */}
          {retainer && canAct && !standing ? (
            <RetainerNote retainer={retainer} view={view} className="mx-auto mb-4 max-w-[816px] max-lg:hidden print:hidden" />
          ) : null}
          <article
            aria-label={a.title}
            className="relative mx-auto max-w-[816px] rounded-sm bg-paper px-5 py-8 shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] sm:px-[72px] sm:py-[64px] print:shadow-none"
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

          <footer className="mx-auto mt-4 flex max-w-[816px] flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted">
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

        <aside
          aria-label={canAct ? (approving ? "Approve this agreement" : "Sign this agreement") : "This agreement"}
          className="sticky bottom-0 z-10 flex flex-col gap-3 border-t border-line bg-paper px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgb(14_20_34/0.06)] lg:top-14 lg:bottom-auto lg:h-[calc(100dvh-3.5rem)] lg:w-[328px] lg:shrink-0 lg:gap-5 lg:scroll-pb-36 lg:overflow-y-auto lg:border-t-0 lg:border-l lg:px-5 lg:pt-5 lg:pb-4 lg:shadow-none max-lg:[@media(max-height:30rem)]:static print:hidden"
        >
          <p aria-live="polite" className="sr-only">
            {said}
          </p>
          {standing ? (
            <StandingPanel view={view} standing={standing} retainer={retainer} back={back} portal={portal} arrived={started || finishing} />
          ) : canAct ? (
            <>
              <div className={clsx(started && "max-lg:hidden")}>
                <PanelIntro view={view} inSpector={back !== null} approving={approving} />
                {retainer ? <RetainerNote retainer={retainer} view={view} className="mt-3 lg:hidden" /> : null}
              </div>
              <div className="max-lg:hidden">
                <YourPart fields={toFill} places={places} isDone={isDone} nextId={started ? (next?.id ?? null) : null} auto={auto} color={color} onGo={goTo} />
              </div>
              {started ? (
                <p className="flex items-center justify-between gap-3 text-sm text-ink lg:hidden">
                  <span className="min-w-0 truncate">
                    {next ? (
                      <>
                        <span className="text-muted">Next: </span>
                        {fieldName(next)}
                        {places[next.id] ? <span className="text-muted"> · {places[next.id]}</span> : null}
                      </>
                    ) : (
                      "Check it over, then finish."
                    )}
                  </span>
                  {required.length > 0 ? (
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      {filled} of {required.length} done
                    </span>
                  ) : null}
                </p>
              ) : (
                <div className="max-lg:hidden">
                  <Consent firm={firm.name} consent={consent} onConsent={setConsent} missed={missed} folded={back !== null} boxRef={panelBox} />
                </div>
              )}
              {/* Stays in view however long the steps above it run. */}
              <div className="flex flex-col gap-2 bg-paper lg:sticky lg:bottom-0 lg:-mx-5 lg:px-5 lg:py-1">
                {error ? (
                  <p role="alert" className="text-sm text-danger">
                    <span className="font-semibold">{approving ? "Not approved yet." : "Not signed yet."}</span> {error}
                  </p>
                ) : null}
                <Button
                  ref={action}
                  variant="primary"
                  size="lg"
                  className={PANEL_BUTTON}
                  loading={finishing}
                  // Enter held down on the last signature doesn't run on into finishing.
                  onKeyDown={(e) => {
                    if (e.repeat) e.preventDefault();
                  }}
                  onClick={!started ? begin : next ? step : finish}
                >
                  {!started ? (approving ? "Approve" : "Start signing") : next ? stepName(next) : "Finish signing"}
                </Button>
                <p className={clsx("text-xs leading-relaxed", missed && !consent ? "text-danger" : "text-muted")}>
                  {missed && !consent
                    ? "Tick the box above to agree first."
                    : started && !next
                      ? `You can change anything until you finish.${skipped > 0 ? ` ${skipped} optional ${skipped === 1 ? "box is" : "boxes are"} empty.` : ""}`
                      : !started && a.expires_at
                        ? `Open until ${stampText(a.expires_at, tz)}.`
                        : null}
                </p>
                {started ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted max-lg:hidden">
                    <Check aria-hidden className="size-3.5 text-ok" />
                    You agreed to sign electronically.
                  </p>
                ) : null}
              </div>
            </>
          ) : null}
          <div className="flex flex-col gap-4 max-lg:hidden lg:mt-auto">
            <Signers view={view} />
            {open && acting ? (
              <button type="button" onClick={() => setDeclining(true)} className="self-start text-sm font-medium text-muted hover:text-danger">
                Decline to sign
              </button>
            ) : null}
          </div>
        </aside>
      </div>

      {asking ? (
        <Dialog
          open
          onOpenChange={(o) => {
            if (o) return;
            setAsking(false);
            // The box is in here: nothing outside should point at it.
            setMissed(false);
          }}
          title="Before you sign"
          onCloseAutoFocus={(e) => closed(e, action.current)}
        >
          <Consent firm={firm.name} consent={consent} onConsent={setConsent} missed={missed} folded={back !== null} boxRef={dialogBox} />
          <Button
            variant="primary"
            size="lg"
            className={clsx(PANEL_BUTTON, "mt-4")}
            onClick={() => {
              if (!consent) {
                setMissed(true);
                dialogBox.current?.focus();
                return;
              }
              setAsking(false);
              agreed();
            }}
          >
            {approving ? "Approve" : "Start signing"}
          </Button>
          {missed && !consent ? <p className="mt-2 text-sm text-danger">Tick the box above to agree first.</p> : null}
        </Dialog>
      ) : null}
      {adopting ? (
        <SignatureDialog
          key={`${adopting.kind}-${adopting.id}`}
          open
          kind={adopting.kind as "signature" | "initials"}
          name={me.name}
          ink={color.edge}
          current={(values[adopting.id] as SignatureValue | undefined) ?? adopted[adopting.kind as "signature" | "initials"]}
          like={adopted[adopting.kind === "initials" ? "signature" : "initials"]}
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
            const after = required.find((f) => f.id !== adopting.id && !isDone(f));
            then.current = () => goTo(after?.id);
          }}
          onCloseAutoFocus={(e) => closed(e, document.getElementById(`sign-field-${adopting.id}`))}
        />
      ) : null}
      {leaving && back ? (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) setLeaving(false);
          }}
          title="Leave without signing?"
          description="What you filled in isn't kept. You can come back and sign while it's open."
          footer={
            <>
              <Button variant="ghost" className="max-lg:min-h-11" onClick={() => setLeaving(false)}>
                Keep signing
              </Button>
              <Button variant="primary" className="max-lg:min-h-11" onClick={() => router.push(back)}>
                Leave
              </Button>
            </>
          }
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

const stampDay = (at: string, timeZone: string) =>
  new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });

/** The page's shape while the agreement loads: the letter, and its panel beside or under it. */
export function SigningPageSkeleton() {
  return (
    <div role="status" aria-busy aria-label="Loading the agreement" className="flex flex-1 flex-col">
      <div className="flex h-14 flex-col justify-center gap-1.5 border-b border-line bg-paper px-4 lg:px-5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-56" />
      </div>
      <div className="flex flex-1 flex-col lg:flex-row">
        <div className="flex-1 px-2 py-3 sm:px-4 sm:py-6 lg:px-16">
          <Skeleton className="mx-auto h-[640px] max-w-[816px]" />
        </div>
        <div className="flex flex-col gap-3 border-t border-line bg-paper px-4 py-3 lg:w-[328px] lg:border-t-0 lg:border-l lg:px-5 lg:pt-5">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-28 w-full max-lg:hidden" />
          <Skeleton className="h-12 w-full lg:h-10" />
        </div>
      </div>
    </div>
  );
}
