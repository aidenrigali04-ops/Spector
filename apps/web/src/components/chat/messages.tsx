"use client";

import { clsx } from "clsx";
import { Check, ChevronRight, Copy, FileText, PenLine, Signature, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { CHATS, clientById, type Answer, type Chat, type ContextRef, type Message } from "@/lib/sample-data";
import { SourceRef } from "../shell/preview-views";
import { useShell } from "../shell/shell-context";
import { Button, IconButton } from "../ui";

/** Your message: a quiet grey block on the right, with @mentions you can open. */
export function UserMessage({ text, refs = [] }: { text: string; refs?: ContextRef[] }) {
  const { openRecord } = useShell();
  const parts = splitMentions(text, refs);
  const mentioned = new Set(parts.flatMap((p) => (typeof p === "string" ? [] : [p.ref.id])));
  // The client is in the top bar already, so only files and matters are listed with the message.
  const attached = refs.filter((r) => !mentioned.has(r.id) && r.kind !== "action" && r.kind !== "client");

  return (
    <div className="flex flex-col items-end gap-1.5">
      {attached.length ? (
        <ul aria-label="Attached" className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
          {attached.map((r) => (
            <li key={`${r.kind}-${r.id}`}>
              <button
                type="button"
                onClick={() => openRecord(r)}
                className="flex h-6 max-w-[240px] items-center rounded-sm border border-line bg-card px-2 text-xs text-ink-2 hover:border-line-strong hover:text-ink"
              >
                <span className="truncate">{r.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="max-w-[85%] rounded-lg bg-surface px-4 py-2.5 text-md whitespace-pre-wrap text-ink">
        {parts.map((p, i) =>
          typeof p === "string" ? (
            <span key={i}>{p}</span>
          ) : (
            <button key={i} type="button" onClick={() => openRecord(p.ref)} className="font-medium text-cta-ink hover:underline">
              @{p.said}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

/** "@Acme" and "@Maria Lopez" in a message become links to the client they name. */
function splitMentions(text: string, refs: ContextRef[]): Array<string | { said: string; ref: ContextRef }> {
  const names = refs.flatMap((r) => {
    if (r.kind !== "client") return [];
    const c = clientById(r.id);
    return c ? [c.name, c.short].map((said) => ({ said, ref: r })) : [];
  });
  // Longest first, so "@Maria Lopez" wins over "@Maria".
  names.sort((a, b) => b.said.length - a.said.length);
  const out: Array<string | { said: string; ref: ContextRef }> = [];
  let rest = text;
  for (;;) {
    const at = rest.indexOf("@");
    if (at < 0) break;
    const hit = names.find((n) => rest.startsWith(`@${n.said}`, at));
    if (!hit) {
      out.push(rest.slice(0, at + 1));
      rest = rest.slice(at + 1);
      continue;
    }
    if (at > 0) out.push(rest.slice(0, at));
    out.push({ said: hit.said, ref: hit.ref });
    rest = rest.slice(at + 1 + hit.said.length);
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * An answer, always in the same order, so a lawyer learns where to look:
 * the bottom line, why (up to three reasons, each with its source), what you might be missing,
 * and one next step. A part is left out when there's nothing to say.
 */
export function AnswerMessage({ answer, chat, onPrompt }: { answer: Answer; chat: Chat; onPrompt: (text: string) => void }) {
  const { openPreview, notify, sent } = useShell();
  const sourceTitle = (n: number) => chat.sources.find((s) => s.n === n)?.title;

  const copy = async () => {
    const lines = [
      [answer.lead, answer.rest].filter(Boolean).join(" "),
      ...(answer.why ?? []).map((w) => `- ${w.text}${w.source ? ` [${w.source}]` : ""}`),
      answer.missing ? `You might be missing: ${answer.missing.text}` : "",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      notify("Answer copied.");
    } catch {
      notify("Couldn't copy the answer.");
    }
  };

  return (
    <article data-answer className="group/answer flex flex-col gap-3.5 text-md text-ink">
      <button
        type="button"
        onClick={() => openPreview("steps")}
        className="flex w-fit items-center gap-1.5 rounded-sm text-xs text-muted transition-colors hover:text-ink"
      >
        <span className="flex size-3.5 items-center justify-center rounded-full bg-ok-soft text-ok">
          <Check aria-hidden className="size-2.5" strokeWidth={3.5} />
        </span>
        Read {answer.sourcesRead} {answer.sourcesRead === 1 ? "source" : "sources"} in {answer.seconds}s
        <ChevronRight aria-hidden className="size-3" />
      </button>

      <p>
        <strong className="font-semibold">{answer.lead}</strong>
        {answer.rest ? ` ${answer.rest}` : null}
      </p>

      {answer.why?.length ? (
        <ul className="flex flex-col gap-1.5">
          {answer.why.map((w) => (
            <li key={w.text} className="flex gap-2.5">
              <span aria-hidden className="mt-[11px] size-1 shrink-0 rounded-full bg-muted" />
              <span>
                {w.source ? (
                  <>
                    {head(w.text)}
                    {/* The last word and its source number never split across lines. */}
                    <span className="whitespace-nowrap">
                      {tail(w.text)}
                      <SourceRef n={w.source} title={sourceTitle(w.source)} onClick={() => openPreview("sources", { source: w.source })} />
                    </span>
                  </>
                ) : (
                  w.text
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {answer.missing ? (
        <div className="flex gap-2.5 rounded-md border border-warn-line bg-warn-soft px-3 py-2.5 text-base">
          <TriangleAlert aria-hidden className="mt-[3px] size-4 shrink-0 text-warn-mark" />
          <p>
            <span className="font-medium">You might be missing:</span> {answer.missing.text}{" "}
            {answer.missing.clauseId && chat.doc ? (
              <button
                type="button"
                onClick={() => openPreview("document", { clause: answer.missing!.clauseId })}
                className="font-medium whitespace-nowrap text-cta-ink underline-offset-2 hover:underline"
              >
                Show in draft
              </button>
            ) : null}
          </p>
        </div>
      ) : null}

      <NextStep answer={answer} chat={chat} sent={sent.has(chat.id)} onPrompt={onPrompt} />

      <div className="-ml-1.5 flex items-center gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-hover/answer:opacity-100 md:focus-within:opacity-100">
        <IconButton label="Copy answer" size="sm" onClick={copy}>
          <Copy />
        </IconButton>
      </div>
    </article>
  );
}

function NextStep({ answer, chat, sent, onPrompt }: { answer: Answer; chat: Chat; sent: boolean; onPrompt: (text: string) => void }) {
  const { openPreview, notify, preview } = useShell();
  const draftVisible = preview.open && preview.tab === "document";
  const next = answer.next;
  if (!next) return null;

  if (next.kind === "text") {
    return (
      <p>
        <span className="font-medium">Next:</span> {next.text}
      </p>
    );
  }

  if (next.kind === "sign") {
    if (sent) {
      const names = chat.doc?.signers.map((s) => s.name).join(" and ");
      return (
        <p className="flex items-center gap-2 text-base text-ink-2">
          <Signature aria-hidden className="size-4 text-cta" />
          Out for signature. Waiting on {names}.
        </p>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => openPreview("send")}>
          <Signature aria-hidden />
          {next.label}
        </Button>
        {/* With the draft out of sight (a phone, or the preview closed), the useful second step is seeing it. */}
        {draftVisible ? (
          <Button variant="secondary" onClick={() => notify("Docs arrives next. This draft will open there for editing.")}>
            Edit in Docs
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => openPreview("document")}>
            <FileText aria-hidden />
            View draft
          </Button>
        )}
      </div>
    );
  }

  // Work that leaves the firm (an email, say) starts as a request in the composer, so the lawyer sees it first.
  return (
    <div>
      <Button variant="secondary" onClick={() => onPrompt(next.prompt)}>
        <PenLine aria-hidden />
        {next.label}
      </Button>
    </div>
  );
}

const head = (text: string) => text.slice(0, text.lastIndexOf(" ") + 1);
const tail = (text: string) => text.slice(text.lastIndexOf(" ") + 1);

/** What a message gets while the shell has no model behind it: an honest note, not a fake answer. */
export function OfflineMessage() {
  return (
    <div className="flex flex-col gap-2 text-md text-ink-2">
      <p>
        This build of Spector isn&apos;t connected to a model yet, so there&apos;s no answer to this one. Everything else on screen is sample data you can
        click through.
      </p>
      <p className="text-base text-muted">
        To see how answers look, open{" "}
        {CHATS.map((c, i) => (
          <span key={c.id}>
            {i > 0 ? (i === CHATS.length - 1 ? " or " : ", ") : null}
            <Link href={`/c/${c.id}`} className="text-cta-ink hover:underline">
              {c.railTitle}
            </Link>
          </span>
        ))}
        .
      </p>
    </div>
  );
}

export function MessageList({ messages, chat, onPrompt }: { messages: Message[]; chat?: Chat; onPrompt: (text: string) => void }) {
  return (
    <>
      {messages.map((m) => (
        <div key={m.id} className={clsx(m.role === "user" ? "pt-2" : "")}>
          {m.role === "user" ? (
            <UserMessage text={m.text} refs={m.refs} />
          ) : "answer" in m && chat ? (
            <AnswerMessage answer={m.answer} chat={chat} onPrompt={onPrompt} />
          ) : (
            <OfflineMessage />
          )}
        </div>
      ))}
    </>
  );
}
