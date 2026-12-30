"use client";

import { formatHours, parseDuration } from "@spector/core";
import type { HandOn, HandOnProposal, PassageLink } from "@spector/core/docs";
import { useState, type ReactNode } from "react";
import { KIND } from "../calendar/kinds";
import { ChangeProposals } from "../chat/change-proposals";
import { NativeSelect } from "../billing/native-select";
import { Checkbox, Field, Input, Textarea } from "../ui";
import { PassageButton } from "./passage-button";

/*
 * Work handed on from a document (Slice 8, Task 44), in its panel: the tasks, events, time, message or agreement that
 * was asked for, on the chat's own cards. What a card holds can be changed first, and nothing is made until its Confirm.
 */

/** Asks for the tasks a document leaves to the firm: one of the panel's suggestions. */
export const HAND_ON = "Make tasks from what this leaves us to do";

const EVENT_KINDS = ["deadline", "hearing", "deposition", "meeting", "consultation"] as const;
const WHOLE_FIRM = "It's on no matter, so everyone in the firm can see it.";

/** An hour on, or the end of the day: "14:30" is "15:30". */
const hourOn = (time: string) => (time < "23:00" ? `${String(Number(time.slice(0, 2)) + 1).padStart(2, "0")}${time.slice(2)}` : "23:59");

/** With the way back to the document. Its name goes only where whoever sees the matter can open it. */
function withLink(p: HandOnProposal, doc: { id: string; title: string }): HandOnProposal {
  const link = `${location.origin}/docs/${doc.id}`;
  if (p.kind === "draft_message") return { ...p, text: `${p.text}\n${link}` };
  if (p.kind === "add_task" || p.kind === "add_event") return { ...p, notes: [p.notes, p.on.matterId ? `From “${doc.title}”: ${link}` : `From a document: ${link}`].filter(Boolean).join("\n") };
  return p;
}

/** `alone`: something was brought in with @, and only the document was read. */
export function HandOnCards({ work, doc, alone = false, onGoTo, onEmpty }: { work: Extract<HandOn, { status: "handed" }>; doc: { id: string; title: string }; alone?: boolean; onGoTo: (link: PassageLink) => void; onEmpty?: () => void }) {
  const [proposals, setProposals] = useState<readonly HandOnProposal[]>(() => work.items.map((it) => withLink(it.proposal, doc)));
  const { items, cant, dropped, full, people } = work;
  const change = (i: number, next: HandOnProposal) => setProposals((all) => all.map((p, k) => (k === i ? next : p)));

  return (
    <div className="flex flex-col gap-3">
      {items.length ? (
        <ChangeProposals
          onEmpty={onEmpty}
          proposals={proposals}
          heading={items.length === 1 ? "Confirm this" : `${items.length} to confirm, one by one`}
          onOpen="new_tab"
          fields={(p, i, disabled) => <Fields p={p as HandOnProposal} people={people} disabled={disabled} onChange={(next) => change(i, next)} />}
          under={(i) => {
            const { from, unsure, notes, proposal } = items[i]!;
            const open = (proposal.kind === "add_task" || proposal.kind === "add_event") && !proposal.on.matterId;
            return (
              <>
                {from.length ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {from.map((link) => (
                      <PassageButton key={link.index} link={link} onGoTo={onGoTo} />
                    ))}
                  </div>
                ) : null}
                {unsure.length ? <p className="text-xs text-chip-warn-ink">Check against the text: {unsure.join(", ")}</p> : null}
                {[...notes, ...(open ? [WHOLE_FIRM] : [])].map((note) => (
                  <p key={note} className="text-xs text-ink-2">
                    {note}
                  </p>
                ))}
              </>
            );
          }}
        />
      ) : cant.length ? null : (
        <p>Spector couldn&apos;t tell what to set up from the document. Say what the task or the date is.</p>
      )}
      {cant.map((why) => (
        <p key={why}>{why}</p>
      ))}
      {items.length && dropped ? (
        <p className="text-xs text-muted">{dropped === 1 ? "One more was" : `${dropped} more were`} left out: Spector couldn&apos;t find where the document says {dropped === 1 ? "it" : "them"}.</p>
      ) : null}
      {alone ? <p className="text-xs text-muted">Only this document was read for this, and not what you brought in with @.</p> : null}
      {full ? <p className="text-xs text-muted">There may be more. Select a part of the document and ask about that.</p> : null}
    </div>
  );
}

function Fields({ p, people, disabled, onChange }: { p: HandOnProposal; people: readonly { id: string; name: string }[]; disabled: boolean; onChange: (next: HandOnProposal) => void }) {
  const day = (value: string | null, set: (day: string) => void, label: string, optional = false) => (
    <Small label={label} optional={optional}>
      {(id) => <Input id={id} type="date" value={value ?? ""} disabled={disabled} onChange={(e) => set(e.target.value)} />}
    </Small>
  );
  const title = (label: string, max = 300) => (
    <Small label={label}>{(id) => <Input id={id} value={p.title} maxLength={max} disabled={disabled} onChange={(e) => onChange({ ...p, title: e.target.value })} />}</Small>
  );
  if (p.kind === "add_task")
    return (
      <div className="flex flex-col gap-2">
        {title("Task")}
        <div className="grid grid-cols-2 gap-2">
          <Small label="For">
            {(id) => (
              <NativeSelect id={id} value={p.assignee.id} disabled={disabled} onChange={(e) => onChange({ ...p, assignee: people.find((m) => m.id === e.target.value) ?? p.assignee })}>
                {people.map((m, i) => (
                  <option key={m.id} value={m.id}>
                    {i ? m.name : `${m.name} (you)`}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Small>
          {day(p.day, (d) => onChange({ ...p, day: d || null }), "Due", true)}
          {p.day ? <Small label="Time" optional>{(id) => <Input id={id} type="time" value={p.time ?? ""} disabled={disabled} onChange={(e) => onChange({ ...p, time: e.target.value || null })} />}</Small> : null}
        </div>
        {p.day ? (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-ink-2">
            <Checkbox checked={p.remind} disabled={disabled} onCheckedChange={(on) => onChange({ ...p, remind: on === true })} />
            Remind {p.assignee.id === people[0]?.id ? "me" : p.assignee.name} when it&apos;s due{p.time ? "" : ", at 9:00 AM"}
          </label>
        ) : p.remind ? (
          <p className="text-xs text-ink-2">Choose the day it&apos;s due to be reminded.</p>
        ) : null}
      </div>
    );
  if (p.kind === "add_event")
    return (
      <div className="flex flex-col gap-2">
        {title("Title")}
        <div className="grid grid-cols-2 gap-2">
          <Small label="Kind">
            {(id) => (
              <NativeSelect id={id} value={p.type} disabled={disabled} onChange={(e) => onChange({ ...p, type: e.target.value as (typeof EVENT_KINDS)[number] })}>
                {EVENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND[k].label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Small>
          {day(p.day, (d) => onChange({ ...p, day: d || null }), "Day")}
          <Small label="Starts" optional>
            {(id) => <Input id={id} type="time" value={p.time?.from ?? ""} disabled={disabled} onChange={(e) => onChange({ ...p, time: e.target.value ? { from: e.target.value, to: hourOn(e.target.value) } : null })} />}
          </Small>
          {p.time ? <Small label="Ends">{(id) => <Input id={id} type="time" value={p.time!.to} disabled={disabled} onChange={(e) => e.target.value && onChange({ ...p, time: { from: p.time!.from, to: e.target.value } })} />}</Small> : null}
        </div>
      </div>
    );
  if (p.kind === "log_time")
    return (
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <Hours minutes={p.minutes} disabled={disabled} onChange={(minutes) => onChange({ ...p, minutes })} />
          {day(p.day, (d) => d && onChange({ ...p, day: d }), "Date")}
        </div>
        <Small label="What you did" hint="The client may see this on their invoice.">
          {(id, describedBy) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={2_000} value={p.title} disabled={disabled} onChange={(e) => onChange({ ...p, title: e.target.value })} />}
        </Small>
      </div>
    );
  if (p.kind === "draft_message")
    return (
      <Small label={`To the ${p.title} channel`}>
        {(id) => <Textarea id={id} rows={4} maxLength={4_000} value={p.text} disabled={disabled} onChange={(e) => onChange({ ...p, text: e.target.value })} />}
      </Small>
    );
  return (
    <div className="flex flex-col gap-2">
      {title("Title", 200)}
      <p className="text-xs text-ink-2">{p.template ? `From the template “${p.template.name}”.` : "Starts blank."}</p>
    </div>
  );
}

/** Hours as they're typed: 1.5, 1h30m or 90m. What isn't a length of time counts as none yet. */
function Hours({ minutes, disabled, onChange }: { minutes: number | null; disabled: boolean; onChange: (minutes: number | null) => void }) {
  const [typed, setTyped] = useState(minutes ? formatHours(minutes) : "");
  return (
    <Small label="Hours">
      {(id) => (
        <Input
          id={id}
          value={typed}
          placeholder="1.5 or 1h30m"
          autoComplete="off"
          disabled={disabled}
          onChange={(e) => {
            setTyped(e.target.value);
            onChange(parseDuration(e.target.value));
          }}
        />
      )}
    </Small>
  );
}

const Small = ({ label, hint, optional, children }: { label: string; hint?: string; optional?: boolean; children: (id: string, describedBy?: string) => ReactNode }) => (
  <Field label={label} hint={hint} optional={optional} className="min-w-0 [&>label]:text-xs">
    {({ id, describedBy }) => children(id, describedBy)}
  </Field>
);

