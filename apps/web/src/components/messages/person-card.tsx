"use client";

import { whenDue } from "@spector/core/messages";
import { Briefcase, Mail, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Avatar, Button, Popover } from "@/components/ui";
import { openDirect, person } from "@/server/messages/people-actions";
import type { PersonCard as Details } from "@/server/messages/people";
import type { Result } from "@/server/messages/write";
import { PresenceDot, usePersonState } from "./presence";
import { offline, useMessages } from "./use-messages";

/** A colleague's card, from their name: whether they're here, their status, their role, the matters they're on, and a way to write to them. */
export function PersonCard({ id, name, children }: { id: string; name: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover trigger={children} open={open} onOpenChange={setOpen} label={name} className="w-80">
      {open ? <Card id={id} name={name} /> : null}
    </Popover>
  );
}

function Card({ id, name }: { id: string; name: string }) {
  const { me, now, timeZone } = useMessages();
  const { openRecord } = useShell();
  const router = useRouter();
  const { state, emoji, text, clearsAt } = usePersonState(id);
  const [got, setGot] = useState<Result<Details> | null>(null);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    void person(id)
      .catch(offline("Their details can't be shown."))
      .then((r) => here && setGot(r));
    return () => {
      here = false;
    };
  }, [id]);
  const write = async () => {
    setOpening(true);
    const r = await openDirect(id === me.id ? [] : [id]).catch(offline("The conversation wasn't opened."));
    setOpening(false);
    if (!r.ok) return setProblem(r.error);
    router.push(`/messages/${r.data}`);
    // Lists it in the sidebar: a layout isn't drawn again by going to a page.
    router.refresh();
  };
  const details = got?.ok ? got.data : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar name={name} size="xl" />
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-ink">{name}</p>
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <PresenceDot state={state} />
            {state === "active" ? "Active" : "Away"}
            {details ? `, ${details.role}` : ""}
          </p>
        </div>
      </div>
      {emoji || text ? (
        <p className="text-sm text-ink-2">
          {emoji} {text}
          {clearsAt ? <span className="text-muted">, until {whenDue(clearsAt, now, timeZone)}</span> : null}
        </p>
      ) : null}
      {details?.email ? (
        <a href={`mailto:${details.email}`} className="flex items-center gap-2 truncate rounded-sm text-sm text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          <Mail aria-hidden className="size-4 shrink-0 text-muted" />
          <span className="truncate">{details.email}</span>
        </a>
      ) : null}
      {details?.matters.length ? (
        <section aria-label="Open matters">
          <h3 className="text-xs font-medium text-muted">Open matters</h3>
          <ul className="mt-1 flex max-h-40 flex-wrap gap-1 overflow-y-auto">
            {details.matters.map((m) => (
              <li key={m.id} className="max-w-full">
                <button
                  type="button"
                  onClick={() => openRecord({ kind: "matter", id: m.id, label: m.name })}
                  className="inline-flex h-6 max-w-full items-center gap-1 rounded-full border border-line bg-surface px-2 text-xs font-medium text-ink outline-none hover:bg-surface-strong focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Briefcase aria-hidden className="size-3.5 shrink-0 text-muted" />
                  <span className="truncate">{m.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {!got ? <p className="text-sm text-muted">Loading…</p> : null}
      {problem ?? (got && !got.ok) ? (
        <p role="alert" className="text-sm text-danger">
          {problem ?? (got && !got.ok ? got.error : null)}
        </p>
      ) : null}
      {details ? (
        <Button loading={opening} onClick={() => void write()} className="self-start">
          <MessageCircle aria-hidden />
          {id === me.id ? "Write a note to yourself" : "Message"}
        </Button>
      ) : null}
    </div>
  );
}
