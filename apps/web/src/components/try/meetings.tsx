"use client";

import { clsx } from "clsx";
import { Lock, Plus } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { Avatar, Badge, Button, Checkbox } from "@/components/ui";
import { ME, memberName, TEAM } from "./data/people";
import { nearDate, weekdayDate } from "./dates";
import { clientName, matterName, update, useDemo } from "./store";
import type { Meeting } from "./types";
import { Block, Crumbs, Missing, ModulePage, NothingHere, RowLink, SearchField, TRY, lineLink, useDemoShell } from "./ui";

export function MeetingsHome() {
  const d = useDemo();
  const { own } = useDemoShell();
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const list = d.meetings.filter((m) => words.every((w) => `${m.title} ${clientName(d, m.client)} ${m.notes.map((n) => `${n.heading} ${n.text}`).join(" ")} ${m.people.join(" ")}`.toLowerCase().includes(w))).sort((a, b) => b.on.localeCompare(a.on));
  const todo = d.meetings.flatMap((m) => m.actions.filter((a) => !a.done).map((a) => ({ ...a, meeting: m })));
  return (
    <ModulePage product="meetings" title="Meetings" count={d.meetings.length} actions={<><SearchField value={text} onChange={setText} label="Search notes" /><Button variant="primary" onClick={() => own("meetings")}><Plus aria-hidden /> Add your meeting</Button></>}>
      <div className="grid gap-10 border-t border-line px-4 py-6 md:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Block title="Notes">
          <ul className="border-t border-line">{list.map((m) => <RowLink key={m.id} href={`${TRY}/meetings/${m.id}`} mark={<span className="flex -space-x-1.5">{m.people.slice(0, 2).map((p) => <Avatar key={p} name={p} size="sm" className="ring-2 ring-paper" />)}</span>} title={m.title} detail={m.notes[0]!.text} end={nearDate(m.on, d.today)} />)}</ul>
          {list.length === 0 ? <NothingHere title="No meeting matches">Try a name, or a word from the notes.</NothingHere> : null}
        </Block>
        <Block title="Still to do" count={todo.length}>
          <ul className="border-t border-line">{todo.map((a) => <Action key={a.id} meeting={a.meeting.id} action={a} from={a.meeting.title} today={d.today} />)}</ul>
          {todo.length === 0 ? <p className="py-3 text-muted">Everything from your meetings is done.</p> : null}
        </Block>
      </div>
    </ModulePage>
  );
}

function Action({ meeting, action: a, from, today }: { meeting: string; action: Meeting["actions"][number]; from?: string; today: string }) {
  const id = `act-${a.id}`;
  return (
    <li className="flex items-start gap-3 border-b border-line py-3">
      <Checkbox id={id} checked={a.done} onCheckedChange={(v) => update((d) => ({ ...d, meetings: d.meetings.map((m) => (m.id === meeting ? { ...m, actions: m.actions.map((x) => (x.id === a.id ? { ...x, done: v === true } : x)) } : m)) }))} />
      <span className="min-w-0 flex-1">
        <label htmlFor={id} className={clsx("block", a.done && "text-muted line-through")}>{a.what}</label>
        <span className="block text-muted">{a.who}{a.due ? `, due ${nearDate(a.due, today).replace(/^(?:Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase())}` : ""}{from ? <>, from <Link href={`${TRY}/meetings/${meeting}`} className={lineLink}>{from}</Link></> : null}</span>
        {from ? null : <span className="mt-0.5 block text-ink-2">“{a.words}”</span>}
        {a.client ? <Badge tone="blue" className="mt-1.5">Client’s promise</Badge> : null}
      </span>
    </li>
  );
}

/** A line of the notes, with the words that became tasks marked. */
function Marked({ text, words }: { text: string; words: string[] }) {
  const parts = text.split(new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`));
  return parts.map((part, i) => (i % 2 ? <mark key={i} className="rounded-xs bg-cta-soft text-inherit">{part}</mark> : <Fragment key={i}>{part}</Fragment>));
}

export function MeetingPage({ id }: { id: string }) {
  const d = useDemo();
  const m = d.meetings.find((x) => x.id === id);
  if (!m) return <Missing what="meeting" href={`${TRY}/meetings`} back="Back to Meetings" />;
  const words = m.actions.map((a) => a.words);
  return (
    <>
      <Crumbs items={[{ href: `${TRY}/meetings`, label: "Meetings" }, { label: m.title }]} />
      <div className="border-b border-line px-4 py-4 md:px-6">
        <h1 className="text-xl font-semibold tracking-headline">{m.title}</h1>
        <p className="mt-1 text-muted">{weekdayDate(m.on)}, {m.minutes} minutes, {m.via.toLowerCase()}{m.matter ? <>, <Link href={`${TRY}/matters/${m.matter}`} className={clsx(lineLink, "text-cta-ink")}>{matterName(d, m.matter)}</Link></> : null}</p>
        <p className="mt-2.5 flex flex-wrap gap-1.5">
          <Badge tone="outline">Privileged</Badge>
          {m.template ? <Badge>{m.template}</Badge> : null}
        </p>
      </div>
      <div className="grid gap-10 px-4 py-6 md:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex max-w-[640px] flex-col gap-8">
          <Block title={m.by === memberName(ME) ? "My notes" : `${m.by.split(" ")[0]}’s notes`}>
            <dl className="flex flex-col gap-4 pt-1 text-md">
              {m.notes.map((n) => (
                <div key={n.heading}>
                  <dt className="font-medium">{n.heading}</dt>
                  <dd className="mt-0.5 text-ink-2"><Marked text={n.text} words={words} /></dd>
                </div>
              ))}
            </dl>
          </Block>
          {m.only ? (
            <section aria-label="Private notes" className="rounded-lg bg-cta-soft px-4 py-3.5">
              <h2 className="flex items-center gap-1.5 text-sm font-medium text-cta-ink"><Lock aria-hidden className="size-3.5" /> Only you can see this</h2>
              <p className="mt-1 text-md">{m.only}</p>
            </section>
          ) : null}
        </div>
        <div className="flex flex-col gap-8">
          <Block title="Action items"><ul className="border-t border-line">{m.actions.map((a) => <Action key={a.id} meeting={m.id} action={a} today={d.today} />)}</ul></Block>
          <Block title="People" count={m.people.length}>
            <ul className="flex flex-col gap-3 pt-2">
              {m.people.map((p) => (
                <li key={p} className="flex items-center gap-3">
                  <Avatar name={p} size="md" />
                  <span className="min-w-0"><span className="block font-medium">{p}</span><span className="block text-muted">{m.consent[p] ?? (TEAM.some((t) => t.name === p) ? "At the firm" : "No consent recorded")}</span></span>
                </li>
              ))}
            </ul>
          </Block>
        </div>
      </div>
    </>
  );
}
