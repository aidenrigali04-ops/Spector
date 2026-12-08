"use client";

import { clsx } from "clsx";
import {
  Check,
  CircleCheck,
  Copy,
  Lock,
  SquareArrowOutUpRight,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  CHATS,
  MATTERS,
  clientById,
  fileById,
  matterById,
  type Chat,
  type Clause,
  type ContextRef,
  type Source,
} from "@/lib/sample-data";
import { ClientPreview } from "../crm/client-preview";
import { MatterPreview } from "../crm/matter-preview";
import { PersonPreview } from "../crm/person-preview";
import { Avatar, Button, IconButton, Monogram } from "../ui";
import { useShell } from "./shell-context";

/** Scrolls an element into view and flashes it once, each time `nonce` changes. */
function useFocusTarget(id: string | undefined, nonce: number) {
  useEffect(() => {
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    el.classList.remove("flash");
    void el.offsetWidth; // Restart the animation when the same passage is asked for twice.
    el.classList.add("flash");
  }, [id, nonce]);
}

const sectionLabel = "text-xs font-medium text-muted";

/** A source number. The same small square everywhere: in answers, documents and the source list. */
export function SourceRef({
  n,
  title,
  onClick,
  className,
}: {
  n: number;
  title?: string;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Source ${n}${title ? `: ${title}` : ""}`}
      title={title}
      className={clsx(
        "mx-0.5 inline-flex h-4 min-w-4 -translate-y-px items-center justify-center rounded-xs bg-surface-strong px-1 align-middle font-sans text-2xs leading-none font-semibold text-ink-2 tabular-nums transition-colors hover:bg-cta hover:text-cta-fg",
        className,
      )}
    >
      {n}
    </button>
  );
}

const CHECK_LABEL = {
  verified: { label: "Verified", className: "text-ok", Icon: CircleCheck },
  not_found: { label: "Not found", className: "text-danger", Icon: X },
  mismatch: { label: "Mismatch", className: "text-warn", Icon: TriangleAlert },
  unchecked: { label: "Unchecked", className: "text-muted", Icon: CircleCheck },
} as const;

function CheckBadge({ check }: { check: NonNullable<Source["check"]> }) {
  const { label, className, Icon } = CHECK_LABEL[check];
  return (
    <span
      className={clsx("inline-flex shrink-0 items-center gap-1 text-xs font-medium", className)}
    >
      <Icon aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}

/* ------------------------------------------------------------------ Document */

export function DocumentView({ chat }: { chat: Chat }) {
  const { preview, openPreview, sent, notify } = useShell();
  const doc = chat.doc!;
  const isSent = sent.has(chat.id);
  useFocusTarget(
    preview.tab === "document" && preview.clause ? `clause-${preview.clause}` : undefined,
    preview.nonce,
  );

  const copy = async () => {
    const text = [
      doc.heading.toUpperCase(),
      doc.preamble,
      ...doc.clauses.map((c, i) => `${i + 1}. ${c.heading}. ${c.text}`),
    ].join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      notify("Draft copied as plain text.");
    } catch {
      notify("Couldn't copy the draft.");
    }
  };

  return (
    <div className="px-3 py-4 md:px-8 md:py-6">
      <div className="mx-auto flex max-w-[680px] items-center gap-2 pb-3">
        <span className="text-sm font-medium text-ink">{doc.kind}</span>
        <span
          className={clsx(
            "rounded-xs px-1.5 py-0.5 text-2xs font-medium",
            isSent ? "bg-cta-soft text-cta-ink" : "bg-surface-strong text-ink-2",
          )}
        >
          {isSent ? "Out for signature" : doc.status}
        </span>
        <span className="flex-1" />
        <IconButton label="Copy text" onClick={copy}>
          <Copy />
        </IconButton>
        <IconButton
          label="Open in Docs"
          onClick={() => notify("Docs arrives next. This draft will open there for editing.")}
        >
          <SquareArrowOutUpRight />
        </IconButton>
      </div>

      <article className="mx-auto max-w-[680px] rounded-xs border border-line bg-card px-6 py-8 font-serif text-md text-ink shadow-raise md:px-14 md:py-12">
        <h1 className="text-center font-serif text-base font-semibold tracking-[0.08em] uppercase">
          {doc.heading}
        </h1>
        <p className="mt-6">{doc.preamble}</p>
        <ol className="mt-4 flex flex-col gap-3">
          {doc.clauses.map((c, i) => (
            <li key={c.id} id={`clause-${c.id}`} className="scroll-mt-6 rounded-xs">
              <span className="font-semibold">
                {i + 1}. {c.heading}.
              </span>{" "}
              <ClauseText
                clause={c}
                chat={chat}
                onSource={(n) => openPreview("sources", { source: n })}
              />
            </li>
          ))}
        </ol>

        <div className="mt-10 grid gap-8 sm:grid-cols-2">
          {doc.signers.map((s) => (
            <div key={s.name} className="text-sm leading-6">
              <p className="font-semibold tracking-[0.04em] uppercase">{s.org}</p>
              <p className="mt-6 border-b border-ink/40" aria-hidden />
              <p className="mt-1">
                {s.name}, {s.role}
              </p>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

function ClauseText({
  clause,
  chat,
  onSource,
}: {
  clause: Clause;
  chat: Chat;
  onSource: (n: number) => void;
}) {
  if (clause.source) {
    const src = chat.sources.find((s) => s.n === clause.source);
    return (
      <>
        <mark className="rounded-xs bg-cta-soft px-0.5 text-ink [box-decoration-break:clone]">
          {clause.text}
        </mark>
        <SourceRef n={clause.source} title={src?.title} onClick={() => onSource(clause.source!)} />
      </>
    );
  }
  if (clause.flagged) {
    const flag = chat.messages.flatMap((m) =>
      m.role === "assistant" && "answer" in m && m.answer.missing?.clauseId === clause.id
        ? [m.answer.missing]
        : [],
    )[0];
    return (
      <>
        <mark className="rounded-xs bg-warn-soft px-0.5 text-ink underline decoration-warn-mark decoration-2 underline-offset-4 [box-decoration-break:clone]">
          {clause.text}
        </mark>
        {flag ? (
          <span className="mt-1.5 flex items-start gap-1.5 font-sans text-xs leading-5 text-warn">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn-mark" />
            Proposed by Spector. {flag.text.split(". ")[0]}.
          </span>
        ) : null}
      </>
    );
  }
  return <>{clause.text}</>;
}

/* ------------------------------------------------------------------- Sources */

export function SourcesView({ chat }: { chat: Chat }) {
  const { preview } = useShell();
  const focus = preview.tab === "sources" ? preview.source : undefined;
  useFocusTarget(focus ? `source-${focus}` : undefined, preview.nonce);

  return (
    <div className="flex flex-col gap-3 p-3 md:p-6">
      <p className="text-xs text-muted">
        {chat.sources.length === 1 ? "The source" : `The ${chat.sources.length} sources`} this
        answer used. Marked text is what Spector relied on.
      </p>
      {chat.sources.map((s) => (
        <section
          key={s.n}
          id={`source-${s.n}`}
          aria-label={`Source ${s.n}: ${s.title}`}
          className={clsx(
            "scroll-mt-4 rounded-lg border bg-card p-4",
            focus === s.n ? "border-cta-line" : "border-line",
          )}
        >
          <header className="flex items-start gap-3">
            <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-sm bg-surface-strong text-2xs font-semibold text-ink-2 tabular-nums">
              {s.n}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-medium text-ink">{s.title}</h3>
              <p className="text-xs text-muted">{[s.kind, s.date].filter(Boolean).join(", ")}</p>
            </div>
            {s.check ? <CheckBadge check={s.check} /> : null}
          </header>
          {s.summary ? (
            <p className="mt-3 text-sm text-ink-2">
              <span className={clsx(sectionLabel, "mr-2")}>Summary</span>
              {s.passage}
            </p>
          ) : (
            <blockquote className="mt-3 border-l-2 border-line pl-3 font-serif text-[14px] leading-6 text-muted">
              {s.before}
              <mark className="rounded-xs bg-cta-soft px-0.5 text-ink [box-decoration-break:clone]">
                {s.passage}
              </mark>
              {s.after}
            </blockquote>
          )}
        </section>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------- Steps */

export function StepsView({ chat }: { chat: Chat }) {
  const total = chat.steps.reduce((t, s) => t + s.seconds, 0);
  return (
    <div className="p-3 md:p-6">
      <p className="text-xs text-muted">
        {chat.steps.length} steps in {Math.max(1, Math.round(total))}s
      </p>
      <ol className="mt-4">
        {chat.steps.map((s, i) => (
          <li key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
            {i < chat.steps.length - 1 ? (
              <span aria-hidden className="absolute top-6 bottom-1 left-[9px] w-px bg-line" />
            ) : null}
            <span className="relative mt-px flex size-[19px] shrink-0 items-center justify-center rounded-full bg-ok-soft text-ok">
              <Check aria-hidden className="size-3" strokeWidth={3} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">{s.label}</p>
              {s.detail ? <p className="mt-0.5 text-xs leading-5 text-muted">{s.detail}</p> : null}
            </div>
            <span className="shrink-0 pt-0.5 text-xs text-muted tabular-nums">
              {s.seconds < 0.5 ? "<1s" : `${s.seconds.toFixed(1)}s`}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------------------------------------------------------------------- Send */

/**
 * The approval step before anything leaves the firm. If the answer flagged a gap in the
 * draft, sending waits until the lawyer says they've dealt with it.
 */
export function SendView({ chat }: { chat: Chat }) {
  const { markSent, notify, openPreview, sent, dismissTab } = useShell();
  const doc = chat.doc!;
  const client = clientById(chat.clientId);
  const flaggedIndex = doc.clauses.findIndex((c) => c.flagged);
  const flagged = doc.clauses[flaggedIndex];
  const [confirmed, setConfirmed] = useState(false);
  const firstNames = doc.signers.map((s) => s.name.split(" ")[0]).join(" and ");
  const [message, setMessage] = useState(
    `Hi ${firstNames}, here's the mutual NDA for Acme and Northwind ahead of the Dec 9 kickoff. Please review and sign when you can.\n\nThanks,\nRachel`,
  );
  const isSent = sent.has(chat.id);

  const send = () => {
    markSent(chat.id);
    notify(
      "Sample only, so nothing was sent. In the full product, each signer gets a signing link now.",
    );
    openPreview("document");
  };

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-5 p-4 md:p-6">
      <header>
        <h2 className="heading text-lg text-ink">
          {isSent ? "Out for signature" : "Send for signature"}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {isSent
            ? "Waiting on both signers. You'll see it here when each one signs."
            : `${doc.title}. Nothing is sent until you press Send.`}
        </p>
      </header>

      <section>
        <h3 className={sectionLabel}>Signers, in order</h3>
        <ol className="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
          {doc.signers.map((s, i) => (
            <li key={s.name} className="flex items-center gap-3 px-3 py-2.5">
              <span className="w-3 text-xs text-muted tabular-nums">{i + 1}</span>
              <Avatar name={s.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink">{s.name}</p>
                <p className="truncate text-xs text-muted">
                  {s.role}, {s.org}
                </p>
                <p className="truncate text-xs text-muted">{s.email}</p>
              </div>
              {isSent ? <span className="text-xs text-muted">Waiting</span> : null}
            </li>
          ))}
        </ol>
      </section>

      {isSent ? null : (
        <>
          <section>
            <label htmlFor="send-message" className={sectionLabel}>
              Message
            </label>
            <textarea
              id="send-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={5}
              className="mt-2 w-full resize-y rounded-md border border-line-strong bg-card px-3 py-2 text-base text-ink outline-none focus:border-cta-line focus-visible:outline-none"
            />
          </section>

          {flagged ? (
            <div className="rounded-lg border border-warn-line bg-warn-soft p-3">
              <p className="flex items-start gap-2 text-sm text-ink">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn-mark" />
                <span>
                  <span className="font-medium">
                    Clause {flaggedIndex + 1}, {flagged.heading}, is still Spector&apos;s proposal.
                  </span>{" "}
                  Confirm it with {client?.contact.name ?? "the client"} before this goes out.{" "}
                  <button
                    type="button"
                    onClick={() => openPreview("document", { clause: flagged.id })}
                    className="font-medium text-cta-ink underline-offset-2 hover:underline"
                  >
                    Show clause
                  </button>
                </span>
              </p>
              <label className="mt-3 flex cursor-pointer items-center gap-2 pl-6 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="size-3.5 accent-cta"
                />
                I&apos;ve confirmed the {flagged.heading?.toLowerCase()}
              </label>
            </div>
          ) : null}

          <footer className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => dismissTab("send")}>
              Cancel
            </Button>
            <Button variant="primary" disabled={Boolean(flagged) && !confirmed} onClick={send}>
              Send for signature
            </Button>
          </footer>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- Record */

/** A record stored in the database has a UUID; the sample clients and matters in chats have short ids. */
const STORED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function RecordView({ record }: { record: ContextRef }) {
  const { preview } = useShell();
  if (record.kind === "client")
    return STORED.test(record.id) ? (
      <ClientPreview id={record.id} nonce={preview.nonce} />
    ) : (
      <ClientRecord id={record.id} />
    );
  if (record.kind === "person") return <PersonPreview id={record.id} nonce={preview.nonce} />;
  if (record.kind === "matter")
    return STORED.test(record.id) ? (
      <MatterPreview id={record.id} nonce={preview.nonce} />
    ) : (
      <MatterRecord id={record.id} />
    );
  return <FileRecord record={record} />;
}

function Missing() {
  return (
    <div className="p-6 text-sm text-muted">
      This record was removed, or you no longer have access to it.
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-1.5 text-sm">
      <dt className="w-32 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-ink">{children}</dd>
    </div>
  );
}

function ClientRecord({ id }: { id: string }) {
  const { startChat, clientContext, forgetFromClient, notify } = useShell();
  const c = clientById(id);
  if (!c) return <Missing />;

  if (c.walled) {
    return (
      <div className="flex flex-col items-start gap-2 p-6">
        <Lock aria-hidden className="size-5 text-icon" />
        <p className="font-medium text-ink">You&apos;re screened from {c.name}</p>
        <p className="text-sm text-muted">
          An ethical wall keeps you out of this client&apos;s work. If that looks wrong, ask your
          conflicts team.
        </p>
      </div>
    );
  }

  const matters = MATTERS.filter((m) => m.clientId === c.id);
  const chats = CHATS.filter((ch) => ch.clientId === c.id);
  const saved = clientContext[c.id] ?? [];

  return (
    <div className="flex max-w-[640px] flex-col p-4 md:p-6">
      <header className="flex items-start gap-3">
        <Monogram letter={c.name[0]!} className="size-10 rounded-md text-sm" />
        <div className="min-w-0 flex-1">
          <h2 className="heading truncate text-lg text-ink">{c.name}</h2>
          <p className="text-sm text-muted">
            {c.type}, client since {c.since}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => startChat("", [{ kind: "client", id: c.id, label: c.name }])}
        >
          New chat
        </Button>
      </header>

      <dl className="mt-5 border-t border-line pt-3">
        <Field label="Primary contact">
          {c.contact.name}, {c.contact.role}
          {c.contact.email ? <span className="block text-muted">{c.contact.email}</span> : null}
        </Field>
        <Field label="AI-use consent">
          {c.consent.onFile ? (
            <span className="text-ok">On file since {c.consent.since}</span>
          ) : (
            <span className="text-warn">
              Not on file. Spector won&apos;t read this client&apos;s files until it is.
            </span>
          )}
        </Field>
        <Field label="Ethical walls">None affect you</Field>
      </dl>

      <section className="mt-4 border-t border-line pt-4">
        <h3 className={sectionLabel}>Matters</h3>
        <ul className="mt-2 flex flex-col">
          {matters.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate text-ink">{m.title}</span>
              <span className="text-xs text-muted">{m.status}</span>
              {m.next ? (
                <span className="w-36 text-right text-xs text-muted">
                  {m.next.label} {m.next.date}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-4 border-t border-line pt-4">
        <h3 className={sectionLabel}>What Spector knows</h3>
        {saved.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            Nothing saved yet. Select text in an answer and choose Save to {c.short}. Spector uses
            it in every chat about {c.short}.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5">
            {saved.map((item, i) => (
              <li
                key={item}
                className="group flex items-start gap-2 rounded-md bg-surface px-3 py-2 text-sm text-ink-2"
              >
                <span className="flex-1">{item}</span>
                <button
                  type="button"
                  aria-label="Forget this"
                  onClick={() => {
                    forgetFromClient(c.id, i);
                    notify(`Forgotten. Spector won't use it for ${c.short} again.`);
                  }}
                  className="flex size-5 shrink-0 items-center justify-center rounded-sm text-icon opacity-60 group-hover:opacity-100 hover:bg-surface-strong hover:text-ink"
                >
                  <X aria-hidden className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {chats.length ? (
        <section className="mt-4 border-t border-line pt-4">
          <h3 className={sectionLabel}>Chats</h3>
          <ul className="mt-2 flex flex-col">
            {chats.map((ch) => (
              <li key={ch.id}>
                <Link
                  href={`/c/${ch.id}`}
                  className="block rounded-sm py-1.5 text-sm text-cta-ink hover:underline"
                >
                  {ch.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function MatterRecord({ id }: { id: string }) {
  const { openRecord, startChat } = useShell();
  const m = matterById(id);
  if (!m) return <Missing />;
  const c = clientById(m.clientId);
  const chats = CHATS.filter((ch) => ch.matterId === m.id);
  return (
    <div className="flex max-w-[640px] flex-col p-4 md:p-6">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="heading truncate text-lg text-ink">{m.title}</h2>
          <p className="text-sm text-muted">
            {m.area}, {m.status.toLowerCase()}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => startChat("", [{ kind: "matter", id: m.id, label: m.title }])}
        >
          New chat
        </Button>
      </header>
      <dl className="mt-5 border-t border-line pt-3">
        <Field label="Client">
          {c ? (
            <button
              type="button"
              onClick={() => openRecord({ kind: "client", id: c.id, label: c.name })}
              className="text-cta-ink hover:underline"
            >
              {c.name}
            </button>
          ) : (
            "—"
          )}
        </Field>
        <Field label="Lead">{m.lead}</Field>
        {m.next ? (
          <Field label="Next">
            {m.next.label}, {m.next.date}
          </Field>
        ) : null}
      </dl>
      {chats.length ? (
        <section className="mt-4 border-t border-line pt-4">
          <h3 className={sectionLabel}>Chats</h3>
          <ul className="mt-2">
            {chats.map((ch) => (
              <li key={ch.id}>
                <Link
                  href={`/c/${ch.id}`}
                  className="block py-1.5 text-sm text-cta-ink hover:underline"
                >
                  {ch.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function FileRecord({ record }: { record: ContextRef }) {
  const { startChat } = useShell();
  if (record.id.startsWith("upload:")) {
    return (
      <div className="flex flex-col gap-1 p-4 md:p-6">
        <h2 className="heading truncate text-lg text-ink">{record.label}</h2>
        <p className="text-sm text-muted">
          Added from your computer. Spector reads it when you send your message.
        </p>
      </div>
    );
  }
  const f = fileById(record.id);
  if (!f) return <Missing />;
  // The sample chats quote some of these files; show that text rather than an empty frame.
  const quoted = CHATS.flatMap((ch) => ch.sources).find((s) => s.title === f.label);
  return (
    <div className="flex max-w-[640px] flex-col p-4 md:p-6">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="heading truncate text-lg text-ink">{f.label}</h2>
          <p className="text-sm text-muted">{f.detail}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => startChat("", [record])}>
          Use in a new chat
        </Button>
      </header>
      {quoted && !quoted.summary ? (
        <div className="mt-5 rounded-xs border border-line bg-card px-6 py-6 font-serif text-[14px] leading-6 text-ink-2 shadow-raise">
          {quoted.before}
          {quoted.passage}
          {quoted.after}
        </div>
      ) : (
        <p className="mt-5 text-sm text-muted">
          Spector has read this file. Opening files here arrives with Docs.
        </p>
      )}
    </div>
  );
}
