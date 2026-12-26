"use client";

import { exactTime, timeRange } from "@spector/core";
import { PARTICIPANT_ROLE_LABEL, roleOf } from "@spector/core/meetings";
import { clsx } from "clsx";
import { Lock } from "lucide-react";
import Link from "next/link";
import type { MeetingGlance } from "@/server/meetings/glance";
import { ProductLogo } from "../brand/logos";
import { Block, Empty, PreviewLoad } from "../crm/preview-parts";
import { PersonValue, Prop } from "../crm/record-parts";
import { summaryStore } from "../crm/summary-store";
import { useShell, type ContextRef } from "../shell/shell-context";
import { Badge, buttonClass } from "../ui";

/*
 * A meeting beside whatever led to it (redesign R5), as the client and matter previews are: when and how it happened,
 * what it's filed under, who was there, what the notes say and what came of it. Open meeting goes to its page, where
 * the notes are written. Read from /api/meetings/[id] as the signed-in person: a colleague's private note isn't in it.
 */

const meetings = summaryStore<MeetingGlance>((id) => `/api/meetings/${encodeURIComponent(id)}`);

export function MeetingPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = meetings.useSummary(id, nonce);
  return (
    <PreviewLoad current={current} what="meeting" onRetry={() => meetings.retry(id)}>
      {(meeting) => <Glance meeting={meeting} />}
    </PreviewLoad>
  );
}

function Glance({ meeting: m }: { meeting: MeetingGlance }) {
  const { openRecord, dismissRecord } = useShell();
  const day = exactTime(new Date(m.startsAt), m.timeZone).split(",").slice(0, 2).join(",");
  // Filed under opens the matter (or the client) in the preview, as a document's does.
  const filed: ContextRef | null = m.matter
    ? { kind: "matter", id: m.matter.id, label: m.matter.name, ...(m.client && { clientId: m.client.id }) }
    : m.client && { kind: "client", id: m.client.id, label: m.client.name };
  return (
    <div className="flex flex-col gap-5 p-4 md:p-5">
      <div>
        <header className="flex items-start gap-3">
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface">
            <ProductLogo product="meetings" size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-semibold break-words text-ink">{m.title}</h2>
            <p className="mt-0.5 text-sm text-muted">{[day, timeRange(m.startsAt, m.endsAt, m.timeZone, m.clock), m.how].filter(Boolean).join(" · ")}</p>
          </div>
          {m.state === "canceled" ? <Badge tone="neutral">Canceled</Badge> : m.needsReview ? <Badge tone="warn">Needs review</Badge> : null}
        </header>
        <div className="mt-4 flex flex-wrap gap-2">
          {/* The meeting, in place of its preview; a ⌘- or Ctrl-click opens it in a new tab. */}
          <Link
            href={`/meetings/${m.id}`}
            className={buttonClass("primary", "sm")}
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) dismissRecord();
            }}
          >
            Open meeting
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <Prop label="Filed under" className="col-span-2">
          {filed ? (
            <button
              type="button"
              onClick={() => openRecord(filed)}
              className="max-w-full truncate rounded-sm text-left font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
            >
              {[m.client?.name, m.matter?.name].filter(Boolean).join(" · ")}
            </button>
          ) : (
            <span className="text-muted">Not filed</span>
          )}
        </Prop>
        <Prop label="Run by">
          <PersonValue name={m.organizer} />
        </Prop>
      </dl>

      <Block title="Notes">
        {m.notes.length ? (
          <ul className="flex flex-col gap-3">
            {m.notes.map((n) => (
              <li key={n.id}>
                <p className="flex items-center gap-1.5 text-xs text-muted">
                  {n.private ? <Lock aria-hidden className="size-3 shrink-0" /> : null}
                  {n.private ? "Your private note" : n.mine ? "You" : n.author}
                </p>
                <p className="mt-0.5 line-clamp-6 text-sm break-words whitespace-pre-line text-ink-2">{n.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No notes you can read yet.</Empty>
        )}
      </Block>

      {m.tasks.length ? (
        <Block title="Action items" count={m.tasks.length}>
          <ul className="flex flex-col gap-2">
            {m.tasks.map((t) => (
              <li key={t.id} className="min-w-0">
                <p className={clsx("text-sm break-words", t.done ? "text-muted line-through" : "text-ink")}>{t.title}</p>
                <p className="text-xs text-muted">
                  {t.owner}
                  {t.done ? ", done" : t.dueAt ? `, due ${exactTime(new Date(t.dueAt), m.timeZone)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      <Block title="People" count={m.people.length}>
        {m.people.length ? (
          <ul className="flex flex-col">
            {m.people.map((p) => {
              const role = roleOf({ role: p.role, userId: p.member ? p.id : null });
              return (
                <li key={p.id} className="flex min-w-0 items-baseline gap-2 py-1 text-sm">
                  <span className="truncate text-ink">{p.name}</span>
                  {/* The other side is marked, as a matter's parties are. */}
                  {role ? <span className={clsx("shrink-0 text-xs", role === "opposing_counsel" ? "font-medium text-warn" : "text-muted")}>{PARTICIPANT_ROLE_LABEL[role]}</span> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Nobody is listed on this meeting yet.</Empty>
        )}
      </Block>
    </div>
  );
}
