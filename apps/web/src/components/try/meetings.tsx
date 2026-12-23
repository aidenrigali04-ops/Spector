"use client";

import { clsx } from "clsx";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar, Button, Checkbox } from "@/components/ui";
import { nearDate, weekdayDate } from "./dates";
import { clientName, matterName, update, useDemo } from "./store";
import { Block, Crumbs, Missing, ModulePage, NothingHere, RowLink, SearchField, TRY, lineLink, useDemoShell } from "./ui";

export function MeetingsHome() {
  const d = useDemo();
  const { own } = useDemoShell();
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const list = d.meetings.filter((m) => words.every((w) => `${m.title} ${clientName(d, m.client)} ${m.summary.join(" ")} ${m.transcript.map((t) => t.said).join(" ")}`.toLowerCase().includes(w))).sort((a, b) => b.on.localeCompare(a.on));
  const todo = d.meetings.flatMap((m) => m.actions.filter((a) => !a.done).map((a) => ({ ...a, meeting: m })));
  return (
    <ModulePage product="meetings" title="Meetings" count={d.meetings.length} actions={<><SearchField value={text} onChange={setText} label="Search notes and transcripts" /><Button variant="primary" onClick={() => own("meetings")}><Plus aria-hidden /> Add your meeting</Button></>}>
      <div className="grid gap-10 border-t border-line px-4 py-6 md:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Block title="Notes">
          <ul className="border-t border-line">{list.map((m) => <RowLink key={m.id} href={`${TRY}/meetings/${m.id}`} mark={<span className="flex -space-x-1.5">{m.people.slice(0, 2).map((p) => <Avatar key={p} name={p} size="sm" className="ring-2 ring-paper" />)}</span>} title={m.title} detail={m.summary[0]} end={nearDate(m.on, d.today)} />)}</ul>
          {list.length === 0 ? <NothingHere title="No meeting matches">Try a word someone said.</NothingHere> : null}
        </Block>
        <Block title="Still to do" count={todo.length}>
          <ul className="border-t border-line">{todo.map((a) => <Action key={a.id} meeting={a.meeting.id} action={a} from={a.meeting.title} />)}</ul>
          {todo.length === 0 ? <p className="py-3 text-muted">Everything from your meetings is done.</p> : null}
        </Block>
      </div>
    </ModulePage>
  );
}

function Action({ meeting, action, from }: { meeting: string; action: { id: string; what: string; who: string; done: boolean }; from?: string }) {
  const id = `act-${action.id}`;
  return (
    <li className="flex items-start gap-3 border-b border-line py-3">
      <Checkbox id={id} checked={action.done} onCheckedChange={(v) => update((d) => ({ ...d, meetings: d.meetings.map((m) => (m.id === meeting ? { ...m, actions: m.actions.map((a) => (a.id === action.id ? { ...a, done: v === true } : a)) } : m)) }))} />
      <span className="min-w-0">
        <label htmlFor={id} className={clsx("block", action.done && "text-muted line-through")}>{action.what}</label>
        <span className="block text-muted">{action.who}{from ? <>, from <Link href={`${TRY}/meetings/${meeting}`} className={lineLink}>{from}</Link></> : null}</span>
      </span>
    </li>
  );
}

export function MeetingPage({ id }: { id: string }) {
  const d = useDemo();
  const m = d.meetings.find((x) => x.id === id);
  if (!m) return <Missing what="meeting" href={`${TRY}/meetings`} back="Back to Meetings" />;
  return (
    <>
      <Crumbs items={[{ href: `${TRY}/meetings`, label: "Meetings" }, { label: m.title }]} />
      <div className="border-b border-line px-4 py-4 md:px-6">
        <h1 className="text-xl font-semibold tracking-headline">{m.title}</h1>
        <p className="mt-1 text-muted">{weekdayDate(m.on)}, {m.minutes} minutes, {m.via.toLowerCase()}{m.matter ? <>, <Link href={`${TRY}/matters/${m.matter}`} className={clsx(lineLink, "text-cta-ink")}>{matterName(d, m.matter)}</Link></> : null}</p>
      </div>
      <div className="grid gap-10 px-4 py-6 md:px-6 lg:grid-cols-2">
        <div className="flex max-w-[640px] flex-col gap-8">
          <Block title="What was said"><ul className="flex list-disc flex-col gap-2 pl-5 text-md">{m.summary.map((x) => <li key={x}>{x}</li>)}</ul></Block>
          <Block title="Decisions"><ul className="flex list-disc flex-col gap-2 pl-5 text-md">{m.decisions.map((x) => <li key={x}>{x}</li>)}</ul></Block>
          <Block title="To do"><ul className="border-t border-line">{m.actions.map((a) => <Action key={a.id} meeting={m.id} action={a} />)}</ul></Block>
        </div>
        <Block title="Transcript">
          <ol className="flex flex-col gap-5 pt-2">
            {m.transcript.map((t) => (
              <li key={t.at} className="flex gap-3">
                <Avatar name={t.who} size="md" />
                <div><p><span className="font-medium">{t.who}</span> <span className="text-muted tabular-nums">{t.at}</span></p><p className="mt-0.5 text-md text-ink-2">{t.said}</p></div>
              </li>
            ))}
          </ol>
          <p className="pt-6 text-xs text-muted">Parts of the call, from a made-up recording.</p>
        </Block>
      </div>
    </>
  );
}
