"use client";

import { askedFor, BLANK_ROLES, type AgreementPlan, type AgreementPlanning, type PlanPart } from "@spector/core/agreements";
import { WRITE_REQUEST_MAX } from "@spector/core/docs";
import { ArrowLeft, ChevronDown, FileText, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import { useClientChoice } from "@/lib/use-client-choice";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { OFFLINE_COPY } from "../ai/asking";
import { useShell } from "../shell/shell-context";
import { Button, Callout, DialogClose, Field, Input, Menu, MenuContent, MenuItem, MenuTrigger, Textarea } from "../ui";
import { calledFor, FiledUnder, NAME_MAX, PICK_A_CLIENT, SignsForClient, signsForClient, useFiledFor, type FiledFor, type StartedFrom } from "./filed-for";
import { keepPlan, planToKeep } from "./plan-rows";

/*
 * New agreement from the lawyer's own words (AI in Agreements, part 6). They say what they need and whose it is; Spector
 * names the closest of the firm's templates and lists what they asked for that it lacks. The lawyer picks the template,
 * and the draft is made from it word for word, by the same action as one picked in the gallery. What it lacks is written
 * from the draft, a part at a time, and read before it goes in. Nothing is made until they press Create.
 */

export const DESCRIBE_IT = "Describe it";

const SAYS = {
  unusable: "Nothing came back that can be used. Try again, or say it another way.",
  refused: "Spector couldn't plan this one. Start from a template instead.",
};

interface Planned {
  plan: AgreementPlan;
  /** The lawyer picked its template. Otherwise it's the closest that Spector found. */
  picked: boolean;
  /** What it's the plan of: the same words for the same client are planned once. */
  of: string;
  /** Tells one plan from the next. */
  n: number;
}

export function DescribeAgreement({ templates, onBack, ...from }: StartedFrom & { templates: readonly AgreementTemplate[]; onBack: () => void }) {
  const filed = useFiledFor(from);
  const [request, setRequest] = useState("");
  const [planned, setPlanned] = useState<Planned | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const running = useRef<AbortController | null>(null);
  /** What's being read. */
  const reads = useRef("");
  useEffect(() => () => running.current?.abort(), []);

  const { client, matter } = filed;
  const of = JSON.stringify([request.trim(), client?.id, matter]);
  /** `use`: the template they chose, null for none; left out, Spector looks for the closest. */
  const ask = async (use?: string | null) => {
    if (!client) return setMissing(true);
    setMissing(false);
    if (use === undefined && planned?.of === of) return setReading(true);
    running.current?.abort();
    const asked = new AbortController();
    running.current = asked;
    reads.current = of;
    setBusy(true);
    setNote(null);
    const done = (says: string | null) => {
      if (asked.signal.aborted) return;
      setBusy(false);
      setNote(says);
    };
    try {
      const response = await fetch("/api/agreements/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: request.trim(), client_id: client.id, matter_id: matter || null, ...(use === undefined ? {} : { template_id: use }) }),
        signal: asked.signal,
      });
      const body = (await response.json().catch(() => null)) as { planning?: AgreementPlanning; error?: string } | null;
      const planning = response.ok ? body?.planning : undefined;
      if (!planning) return done(body?.error ?? OFFLINE_COPY);
      if (planning.status !== "planned") return done(planning.status === "declined" ? planning.why : SAYS[planning.status]);
      if (asked.signal.aborted) return;
      setPlanned((was) => ({ plan: planning.plan, picked: typeof use === "string", of, n: (was?.n ?? 0) + 1 }));
      setReading(true);
      done(null);
    } catch {
      done(OFFLINE_COPY);
    }
  };
  const stop = () => {
    running.current?.abort();
    setBusy(false);
  };
  // Words changed since, or another client: an answer to what they were would open over what they are.
  useEffect(() => {
    if (!busy || reads.current === of) return;
    running.current?.abort();
    setBusy(false);
  }, [busy, of]);

  if (reading && planned)
    return (
      <Plan
        key={planned.n}
        plan={planned.plan}
        picked={planned.picked}
        templates={templates}
        filed={filed}
        busy={busy}
        note={note}
        onUse={(id) => void ask(id)}
        onStop={stop}
        onBack={() => {
          stop();
          setNote(null);
          setReading(false);
        }}
      />
    );
  return (
    <Describe
      filed={filed}
      request={request}
      onRequest={setRequest}
      missing={missing && !client}
      busy={busy}
      note={note}
      onAsk={() => void ask()}
      onStop={stop}
      onBack={() => {
        stop();
        onBack();
      }}
    />
  );
}

function Describe({
  filed,
  request,
  onRequest,
  missing,
  busy,
  note,
  onAsk,
  onStop,
  onBack,
}: {
  filed: FiledFor;
  request: string;
  onRequest: (request: string) => void;
  missing: boolean;
  busy: boolean;
  note: string | null;
  onAsk: () => void;
  onStop: () => void;
  onBack: () => void;
}) {
  const declined = useClientChoice(filed.client ? { kind: "client", id: filed.client.id } : null);
  const ready = request.trim() !== "" && (!filed.client || filed.data !== null);
  return (
    <form
      className="flex flex-col gap-4 px-5 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) onAsk();
      }}
    >
      <Field label="What do you need?" hint="Spector reads your firm's templates and these words, and none of your records.">
        {({ id, describedBy }) => (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            autoFocus
            rows={5}
            maxLength={WRITE_REQUEST_MAX}
            value={request}
            placeholder="Say what it's for and what it should say, like “an engagement letter for the lease dispute, $350 an hour with a $5,000 retainer, invoices due in 15 days, no arbitration”"
            onChange={(e) => onRequest(e.target.value)}
          />
        )}
      </Field>
      <FiledUnder filed={filed} error={missing ? PICK_A_CLIENT : undefined} />
      {declined ? <p className="text-sm text-ink-2">{declined}</p> : null}
      <Said busy={busy} note={note} />
      <Foot back="Templates" onBack={onBack}>
        {busy ? (
          <Button type="button" onClick={onStop}>
            <Square aria-hidden className="fill-current" />
            Stop
          </Button>
        ) : (
          <Button type="submit" variant="primary" disabled={!ready}>
            Find a template
          </Button>
        )}
      </Foot>
    </form>
  );
}

/** What it's doing, and what went wrong. */
const Said = ({ busy, note }: { busy: boolean; note: string | null }) => (
  <div aria-live="polite" className="empty:hidden">
    {busy ? <p className="text-sm text-ink-2">Reading your templates…</p> : note ? <Callout tone="danger">{note}</Callout> : null}
  </div>
);

function Foot({ back, onBack, children }: { back: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
      <Button type="button" variant="ghost" onClick={onBack}>
        <ArrowLeft aria-hidden />
        {back}
      </Button>
      <div className="flex gap-2">
        <DialogClose asChild>
          <Button type="button">Cancel</Button>
        </DialogClose>
        {children}
      </div>
    </div>
  );
}

const quoted = (words: readonly string[]) => words.map((w) => `“${w}”`).join(" ");

/** Where one part stands beside the template. */
function standing({ kind, words, section }: PlanPart, { template, partly }: AgreementPlan): string {
  const under = section ? ` under “${section}”` : section === "" ? " at the start" : "";
  if (kind === "there") return section === null ? "Spector didn’t find it in the template." : `The template says it${under}.`;
  if (kind === "change") return `The template says otherwise${under}. To change.`;
  if (!words.length) return "Spector suggests it. To add.";
  return partly ? "Not in the part Spector read. Look for it in the rest before you add it." : template ? "Not in the template. To add." : "To add.";
}

function Plan({
  plan,
  picked,
  templates,
  filed,
  busy,
  note,
  onUse,
  onStop,
  onBack,
}: {
  plan: AgreementPlan;
  picked: boolean;
  templates: readonly AgreementTemplate[];
  filed: FiledFor;
  busy: boolean;
  note: string | null;
  onUse: (templateId: string | null) => void;
  onStop: () => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const top = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState(() => Object.fromEntries(plan.values.map((v) => [v.key, v.value])));
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, startCreating] = useTransition();
  // The form it was asked from is gone: what came back is read from its start.
  useEffect(() => top.current?.focus(), []);

  const { client, matter, contact, data, whose } = filed;
  const { template, parts, unplaced, signing } = plan;
  const others = templates.filter((t) => t.id !== template?.id);
  const called = template?.name ?? (plan.called || "Agreement");
  const suggested = calledFor(called, whose);
  const roles = template ? templates.find((t) => t.id === template.id)?.roles : BLANK_ROLES;
  const asksWho = !roles || signsForClient(roles);
  const toDo = parts.some((p) => p.kind !== "there") || unplaced.length > 0;

  const create = () => {
    if (!client) return;
    setError(null);
    startCreating(async () => {
      const made = await agreementAction("create_agreement", {
        template_id: template?.id ?? null,
        client_id: client.id,
        matter_id: matter || null,
        title: title.trim() || suggested,
        contact_person_id: contact || undefined,
      });
      if (!made.ok) return setError(made.message);
      const { agreement_id: id } = made.data as { agreement_id: string };
      const given = Object.fromEntries(Object.entries(values).flatMap(([key, value]) => (value.trim() ? [[key, value.trim()]] : [])));
      if (Object.keys(given).length) {
        const set = await agreementAction("set_agreement_variables", { agreement_id: id, values: given, expected: Object.fromEntries(Object.keys(given).map((key) => [key, ""])) }).catch(() => null);
        // The draft is there all the same, with its blanks to fill.
        if (!set?.ok) notify(`The blanks weren't filled in: ${set?.message ?? OFFLINE_COPY}`, { tone: "danger" });
      }
      const kept = planToKeep(plan);
      if (kept) keepPlan(id, kept);
      notify(`Created “${title.trim() || suggested}”`);
      router.push(`/agreements/${id}${kept ? "?ai=1" : ""}`);
    });
  };

  return (
    <form
      className="flex flex-col gap-4 px-5 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) create();
      }}
    >
      <div ref={top} tabIndex={-1} aria-label="The plan" role="group" className="flex flex-col gap-4 outline-none">
        <section aria-label="Template" className="flex flex-col gap-2 rounded-md border border-line p-3">
          <p className="flex items-start gap-2 text-sm">
            <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-cta" />
            <span className="min-w-0">
              <span className="block font-medium text-ink">{template?.name ?? "Blank page"}</span>
              <span className="block text-muted">{template ? `${picked ? "The one you picked." : "The closest of your templates."} It goes in word for word.${plan.partly ? " It’s too long for Spector to read whole: only its first part was compared with what you asked for." : ""}` : "None of your templates is used. It starts with a line each for the client and the firm to sign."}</span>
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {others.length ? (
              <Menu>
                <MenuTrigger asChild>
                  <Button type="button" size="sm" disabled={busy || creating}>
                    {template ? "Use another" : "Use a template"}
                    <ChevronDown aria-hidden />
                  </Button>
                </MenuTrigger>
                <MenuContent align="start" className="z-[calc(var(--z-modal)+1)] max-h-[50vh] w-72">
                  {others.map((t) => (
                    <MenuItem key={t.id} onSelect={() => onUse(t.id)}>
                      {t.name}
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>
            ) : null}
            {template ? (
              <Button type="button" size="sm" variant="ghost" disabled={busy || creating} onClick={() => onUse(null)}>
                None of these
              </Button>
            ) : null}
          </div>
          <Said busy={busy} note={note} />
        </section>

        {parts.length ? (
          <section aria-label="What you asked for" className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-ink">What you asked for</h3>
            <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
              {parts.map((p) => (
                <li key={askedFor(p)} className="flex flex-col gap-0.5 px-3 py-2 text-sm">
                  <span className="font-medium text-ink">{p.name}</span>
                  {p.words.length || p.covers ? <span className="text-ink-2 [overflow-wrap:anywhere]">{p.words.length ? quoted(p.words) : p.covers}</span> : null}
                  <span className="text-xs text-muted">{standing(p, plan)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {unplaced.length ? (
          <section aria-label="Not placed" className="flex flex-col gap-1 text-sm">
            <h3 className="font-medium text-ink">Not placed</h3>
            <p className="text-ink-2">Spector didn&apos;t find where these go. They&apos;ll be on the draft&apos;s list too.</p>
            <ul className="flex list-disc flex-col gap-0.5 pl-5 text-ink-2 marker:text-faint">
              {unplaced.map((words) => (
                <li key={words} className="[overflow-wrap:anywhere]">“{words}”</li>
              ))}
            </ul>
          </section>
        ) : null}

        {plan.values.length ? (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-medium text-ink">Goes in the blanks, as you typed it</legend>
            {plan.values.map((v) => (
              <Field key={v.key} label={v.label}>
                {({ id }) => <Input id={id} value={values[v.key] ?? ""} maxLength={2000} onChange={(e) => setValues((all) => ({ ...all, [v.key]: e.target.value }))} />}
              </Field>
            ))}
          </fieldset>
        ) : null}
      </div>

      {signing.length ? (
        <p className="text-sm text-ink-2 [overflow-wrap:anywhere]">
          {quoted(signing)}: that&apos;s yours to set. {asksWho ? "Pick who signs for the client here, and set the rest on the draft, in Recipients and Fields." : "Set it on the draft, in Recipients and Fields."}
        </p>
      ) : null}
      {data && asksWho ? <SignsForClient filed={filed} /> : null}
      <Field label="Name">{({ id }) => <Input id={id} value={title} placeholder={suggested} onChange={(e) => setTitle(e.target.value)} maxLength={NAME_MAX} />}</Field>

      {error ? <Callout tone="danger">{error}</Callout> : null}
      {toDo ? <p className="text-xs text-muted">What&apos;s to add or change is written on the draft, one at a time, when you ask for it. You read each before it goes in.</p> : null}
      <Foot back="Your words" onBack={onBack}>
        {busy ? (
          <Button type="button" onClick={onStop}>
            <Square aria-hidden className="fill-current" />
            Stop
          </Button>
        ) : (
          <Button type="submit" variant="primary" loading={creating} disabled={!data}>
            Create agreement
          </Button>
        )}
      </Foot>
    </form>
  );
}
