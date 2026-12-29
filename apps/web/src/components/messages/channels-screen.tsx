"use client";

import { channelName } from "@spector/core/messages";
import { Archive, Check, Hash, Lock, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Input, Select } from "@/components/ui";
import { joinChannel, listChannels } from "@/server/messages/channel-actions";
import type { ChannelsPage, ChannelsShown, ListedChannel } from "@/server/messages/channels";
import { useAsk } from "./ask";
import { useLeft, useLeftAt, useLeftWords } from "./left";
import { offline } from "./use-messages";
import { ViewFrame } from "./view-frame";

const SHOWN: { value: ChannelsShown; label: string }[] = [
  { value: "all", label: "All channels" },
  { value: "mine", label: "Channels you’re in" },
  { value: "team", label: "Team channels" },
  { value: "clients", label: "Client channels" },
  { value: "matters", label: "Matter channels" },
  { value: "archived", label: "Archived channels" },
];

/** The list there is, and what was asked for it. */
interface Found extends ChannelsPage {
  show: ChannelsShown;
  words: string;
}

/** The firm's channels: those open to you, to look through, search and join. A fresh visit starts over. */
export function ChannelsScreen(props: { initial: ChannelsPage }) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

function Screen({ initial }: { initial: ChannelsPage }) {
  const router = useRouter();
  const { notify } = useShell();
  const { ask } = useAsk();
  const { words: typed, setWords: setTyped, field } = useLeftWords("channels words");
  const [show, setShow] = useLeft<ChannelsShown>("channels show", "all");
  const [found, setFound] = useLeft<Found>("channels", { ...initial, show: "all", words: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const scroll = useLeftAt<HTMLUListElement>();
  const words = typed.trim();

  /** What's asked for last is what's shown, whatever order the answers come in. */
  const last = useRef(0);
  const read = async (after: ListedChannel | null = null) => {
    const mine = ++last.current;
    const same = found.show === show && found.words === words;
    setBusy(after !== null);
    const r = await listChannels({ words, show, after: after && { name: after.name, id: after.id } }, !after && same ? Math.max(found.channels.length, 50) : undefined).catch(offline("The channels weren't loaded."));
    if (mine !== last.current) return;
    setBusy(false);
    setProblem(r.ok ? null : r.error);
    if (r.ok) setFound((f) => ({ show, words, more: r.data.more, channels: after ? [...f.channels, ...r.data.channels] : r.data.channels }));
  };
  // Asked for once the typing stops. The page brings the first list itself; when it's read again, or Back finds the list
  // as it was left, something may have changed in what's here.
  const given = useRef<ChannelsPage | null>(found.channels === initial.channels ? initial : null);
  const again = useEffectEvent(() => void read());
  useEffect(() => {
    if (given.current === initial && !words && show === "all" && last.current === 0) return;
    given.current = initial;
    const timer = setTimeout(again, 200);
    return () => clearTimeout(timer);
  }, [words, show, initial]);

  const join = async (c: ListedChannel) => {
    setJoining(c.id);
    const r = await joinChannel(c.id).catch(offline("You haven't joined it."));
    setJoining(null);
    if (!r.ok) return notify(r.error, { tone: "danger" });
    setFound((f) => ({ ...f, channels: f.channels.map((x) => (x.id === c.id ? { ...x, joined: true, members: x.members === null ? null : x.members + 1 } : x)) }));
    notify(`You joined #${c.name}`);
    router.refresh();
  };

  const name = channelName(words);
  const nothing = words ? `No channel matches “${words}”.` : show === "archived" ? "No channel is archived." : show === "mine" ? "You aren’t in any channels yet." : "There are none yet.";
  return (
    <ViewFrame
      title="Channels"
      back
      action={
        <Button size="sm" onClick={(e) => ask({ what: "channel" }, e.currentTarget)}>
          <Plus aria-hidden />
          Create a channel
        </Button>
      }
    >
      <div className="flex shrink-0 flex-wrap gap-2 border-b border-line px-5 py-3">
        <div className="min-w-52 flex-1">
          <Input ref={field} type="search" aria-label="Search channels" placeholder="Search by name or what it’s for" autoComplete="off" leading={<Search aria-hidden className="size-4" />} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <div className="w-52 max-[26rem]:w-full">
          <Select aria-label="Which channels" value={show} onValueChange={(v) => setShow(v as ChannelsShown)} options={SHOWN} />
        </div>
      </div>
      <p role="status" className="sr-only">
        {found.words || found.show !== "all" ? `${found.channels.length}${found.more ? " or more" : ""} ${found.channels.length === 1 ? "channel" : "channels"}` : ""}
      </p>
      {problem ? (
        <p role="alert" className="flex items-center gap-2 px-5 pt-4 text-sm text-danger">
          {problem}
          <Button variant="link" size="sm" onClick={() => void read()}>
            Try again
          </Button>
        </p>
      ) : null}
      {found.channels.length === 0 && !problem ? (
        <div className="flex flex-col items-start gap-3 px-5 py-6 text-sm text-muted">
          {nothing}
          <div className="flex flex-wrap gap-2 empty:hidden">
            {words && show !== "archived" ? (
              <Button
                size="sm"
                onClick={() => {
                  setShow("archived");
                  // The button goes away with what it answered.
                  field.current?.focus();
                }}
              >
                <Archive aria-hidden />
                Look in archived channels
              </Button>
            ) : null}
            {name ? (
              <Button size="sm" onClick={() => ask({ what: "channel", name: words }, field.current)}>
                <Plus aria-hidden />
                Create #{name}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      <ul {...scroll} aria-label="Channels" className="min-h-0 flex-1 overflow-y-auto">
        {found.channels.map((c) => (
          <Listed key={c.id} channel={c} joining={joining === c.id} onJoin={() => void join(c)} />
        ))}
        {found.more ? (
          <li className="px-5 py-3">
            <Button size="sm" loading={busy} onClick={() => void read(found.channels.at(-1))}>
              Show more
            </Button>
          </li>
        ) : null}
      </ul>
    </ViewFrame>
  );
}

function Listed({ channel: c, joining, onJoin }: { channel: ListedChannel; joining: boolean; onJoin: () => void }) {
  const Icon = c.kind === "private" ? Lock : Hash;
  const facts = [c.joined && "Joined", c.archived && "Archived", c.members !== null && (c.members === 1 ? "1 member" : `${c.members} members`), c.record, c.about].filter(Boolean).join(" · ");
  return (
    <li className="flex items-center gap-3 border-b border-line pr-5 hover:bg-surface">
      <Link href={`/messages/${c.id}`} className="min-w-0 flex-1 py-2.5 pl-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="flex items-center gap-1.5 text-[15px] font-medium text-ink">
          <Icon aria-hidden className="size-4 shrink-0 text-muted" />
          <span className="truncate">{c.name}</span>
          {c.kind === "private" ? <span className="sr-only">, private</span> : null}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1 text-sm text-muted">
          {c.joined ? <Check aria-hidden className="size-3.5 shrink-0 text-ink-2" /> : null}
          <span className="truncate">{facts}</span>
        </span>
      </Link>
      {c.joined || c.archived || c.onlyView ? null : (
        <Button size="sm" loading={joining} onClick={onJoin}>
          Join<span className="sr-only"> #{c.name}</span>
        </Button>
      )}
    </li>
  );
}
