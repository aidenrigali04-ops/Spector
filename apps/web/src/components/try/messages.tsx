"use client";

import { clsx } from "clsx";
import { ArrowUp, ChevronLeft, Hash, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { Avatar, Button } from "@/components/ui";
import { ME, memberName } from "./data/people";
import { clock, nearDate } from "./dates";
import { current, matterName, newId, update, useDemo } from "./store";
import type { Channel, Demo, Message } from "./types";
import { Missing, ModulePage, TRY, lineLink, useDemoShell } from "./ui";

const linkTitle = (d: Demo, l: NonNullable<Message["link"]>) =>
  l.kind === "docs" ? d.docs.find((x) => x.id === l.id)?.title : l.kind === "agreements" ? d.agreements.find((x) => x.id === l.id)?.name : l.kind === "invoices" ? `Invoice ${d.invoices.find((x) => x.id === l.id)?.number ?? ""}` : d.matters.find((x) => x.id === l.id)?.name;

/** Channels on the left, the conversation on the right; one at a time on a phone. */
export function Messages({ id }: { id: string | null }) {
  const d = useDemo();
  const { own } = useDemoShell();
  const shown = id ? d.channels.find((c) => c.id === id) : d.channels[0];
  if (!shown) return <Missing what="channel" href={`${TRY}/messages`} back="Back to Messages" />;
  const item = (c: Channel) => (
    <li key={c.id}>
      <Link href={`${TRY}/messages/${c.id}`} aria-current={c.id === shown.id ? "page" : undefined} className={clsx("flex h-9 items-center gap-2.5 rounded-md px-2 hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta", c.id === shown.id && "md:bg-surface-strong", c.unread > 0 ? "font-semibold text-ink" : "text-ink-2")}>
        {c.kind === "channel" ? <Hash aria-hidden className="size-4 text-icon" /> : <Avatar name={c.name} size="xs" />}
        <span className="min-w-0 flex-1 truncate">{c.name}</span>
        {c.unread > 0 ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-cta px-1.5 text-xs text-cta-fg">{c.unread}<span className="sr-only"> unread</span></span> : null}
      </Link>
    </li>
  );
  return (
    <div className="flex h-full min-h-0">
      <div className={clsx("w-full shrink-0 flex-col overflow-y-auto border-r border-line md:flex md:w-64", id ? "hidden" : "flex")}>
        <ModulePage product="messages" title="Messages">
          <nav aria-label="Conversations" className="px-2 pb-4 md:px-4">
            <h2 className="px-2 pb-1 text-xs font-medium text-muted">Channels</h2>
            <ul>{d.channels.filter((c) => c.kind === "channel").map(item)}</ul>
            <h2 className="px-2 pt-5 pb-1 text-xs font-medium text-muted">Direct messages</h2>
            <ul>{d.channels.filter((c) => c.kind === "direct").map(item)}</ul>
            <button type="button" onClick={() => own("team")} className="mt-3 flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-ink-2 hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-cta">
              <UserPlus aria-hidden className="size-4 text-icon" /> Invite your team
            </button>
          </nav>
        </ModulePage>
      </div>
      <Conversation key={shown.id} channel={shown} picked={id !== null} />
    </div>
  );
}

function Conversation({ channel: c, picked }: { channel: Channel; picked: boolean }) {
  const d = useDemo();
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const n = c.messages.length;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [n]);
  // Opening a conversation reads it.
  useEffect(() => {
    if (picked && c.unread > 0) update((x) => ({ ...x, channels: x.channels.map((y) => (y.id === c.id ? { ...y, unread: 0 } : y)) }));
  }, [picked, c.id, c.unread]);
  const send = () => {
    if (!text.trim()) return;
    const now = new Date();
    const m: Message = { id: newId("msg"), by: ME, day: current().today, time: clock(now.getHours() * 60 + now.getMinutes()), text: text.trim() };
    update((x) => ({ ...x, channels: x.channels.map((y) => (y.id === c.id ? { ...y, unread: 0, messages: [...y.messages, m] } : y)) }));
    setText("");
  };
  return (
    <section aria-label={c.name} className={clsx("min-w-0 flex-1 flex-col", picked ? "flex" : "hidden md:flex")}>
      <header className="flex min-h-14 items-center gap-3 border-b border-line px-4 md:px-6">
        <Link href={`${TRY}/messages`} aria-label="All conversations" className="rounded-md md:hidden"><ChevronLeft className="size-5" /></Link>
        <div className="min-w-0 py-2">
          <h2 className="truncate text-md font-semibold">{c.kind === "channel" ? "# " : ""}{c.name}</h2>
          <p className="truncate text-muted">{c.about}{c.matter ? <>. <Link href={`${TRY}/matters/${c.matter}`} className={clsx(lineLink, "text-cta-ink")}>{matterName(d, c.matter)}</Link></> : null}</p>
        </div>
      </header>
      <div ref={list} tabIndex={0} role="group" aria-label="Messages" className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
        <ol className="flex flex-col gap-4">
          {c.messages.map((m, i) => (
            <li key={m.id}>
              {m.day !== c.messages[i - 1]?.day ? <p className="flex items-center gap-3 pb-3 text-xs font-medium text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{nearDate(m.day, d.today)}</p> : null}
              <div className="flex gap-3">
                <Avatar name={memberName(m.by)} size="md" />
                <div className="min-w-0">
                  <p><span className="font-semibold">{memberName(m.by)}</span> <span className="text-xs text-muted">{m.time}</span></p>
                  <p className="text-md break-words whitespace-pre-wrap">{m.text}</p>
                  {m.link ? (
                    <Link href={`${TRY}/${m.link.kind}/${m.link.id}`} className="mt-2 inline-flex max-w-full items-center gap-2.5 rounded-lg border border-line-strong px-3 py-2 font-medium hover:bg-surface focus-visible:outline-2 focus-visible:outline-cta">
                      <ProductLogo product={m.link.kind} size={18} /> <span className="truncate">{linkTitle(d, m.link) ?? "Deleted from the sample"}</span>
                    </Link>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <form onSubmit={(e) => (e.preventDefault(), send())} className="m-4 mt-0 flex items-end gap-2 rounded-lg border border-line-strong p-1.5 pl-3 focus-within:border-cta focus-within:shadow-focus md:mx-6">
        <textarea
          aria-label={`Message ${c.name}`}
          placeholder={`Message ${c.kind === "channel" ? "#" : ""}${c.name}`}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          className="field-sizing-content max-h-32 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 outline-none placeholder:text-muted"
        />
        <Button type="submit" variant="primary" size="icon" aria-label="Send message" disabled={!text.trim()}><ArrowUp aria-hidden /></Button>
      </form>
    </section>
  );
}
