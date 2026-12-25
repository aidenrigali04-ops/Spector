"use client";

import { searchPart } from "@spector/core/messages";
import { Briefcase, Building2, Hash, Lock, MessageCircle, Search, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar, Button, Dialog, IconButton, Input } from "@/components/ui";
import { useShell } from "@/components/shell/shell-context";
import { setTopic } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import { Back } from "./phone";
import { useSearch } from "./search-box";

/** The conversation's header: its name and topic, the record as a chip (opens the preview), member faces, and a search of it. */
export function ChannelHeader({ channel }: { channel: ChannelView }) {
  const { openRecord } = useShell();
  const { open: openSearch } = useSearch();
  const Icon =
    channel.kind === "dm" ? MessageCircle : channel.kind === "group_dm" ? Users : channel.kind === "private" ? Lock : Hash;
  const faces = channel.members.slice(0, 3);
  return (
    <header className="@container shrink-0 border-b border-line">
      {/* The name is what gives way last. In a narrow window the record and the topic take a line of their own. */}
      <div className="flex min-h-13 items-center gap-x-3 gap-y-1 px-4 max-md:gap-x-2 @max-[36rem]:flex-wrap @max-[36rem]:py-2">
        <Back />
        <h1 className="flex min-w-0 items-center gap-1.5 text-[17px] font-semibold text-ink @max-[36rem]:basis-0 @max-[36rem]:grow">
          <Icon aria-hidden className="size-4 shrink-0 text-muted" />
          <span className="truncate">{channel.title.replace(/^#/, "")}</span>
        </h1>
        <div className="contents empty:hidden @max-[36rem]:order-last @max-[36rem]:flex @max-[36rem]:basis-full @max-[36rem]:items-center @max-[36rem]:gap-3">
          {channel.record ? (
            <button
              type="button"
              onClick={() => openRecord({ kind: channel.record!.kind, id: channel.record!.id, label: channel.record!.label })}
              className="inline-flex h-6 max-w-56 min-w-24 shrink-[99] items-center gap-1 rounded-full border border-line bg-surface px-2 text-xs font-medium text-ink outline-none hover:bg-surface-strong focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Open ${channel.record.label} in the preview`}
            >
              {channel.record.kind === "matter" ? <Briefcase aria-hidden className="size-3.5 shrink-0 text-muted" /> : <Building2 aria-hidden className="size-3.5 shrink-0 text-muted" />}
              <span className="truncate">{channel.record.label}</span>
            </button>
          ) : null}
          <Topic channel={channel} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5" aria-label={`${channel.memberCount} ${channel.memberCount === 1 ? "member" : "members"}`} role="img">
          <span aria-hidden className="flex gap-0.5">
            {faces.map((m) => (
              <Avatar key={m.id} name={m.name} size="sm" className="ring-2 ring-paper" />
            ))}
          </span>
          <span aria-hidden className="text-sm text-muted">
            {channel.memberCount}
          </span>
        </div>
        <IconButton label="Search in this conversation" onClick={() => openSearch(`${searchPart({ key: "in", value: searchName(channel), quoted: false, not: false })} `)} className="-mr-1.5">
          <Search />
        </IconButton>
      </div>
    </header>
  );
}

/** A conversation as a search names it: "#vendor-nda", "@Rachel Torres", or "me" for your own. */
const searchName = ({ kind, title }: ChannelView): string => (kind !== "dm" && kind !== "group_dm" ? title : title.endsWith(" (you)") ? "me" : `@${title}`);

/** The topic, set from here by anyone who may post; a line in the channel says who did. */
function Topic({ channel }: { channel: ChannelView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (channel.kind === "dm" || channel.kind === "group_dm" || !channel.canPost)
    return channel.topic ? <p className="min-w-0 shrink-[9999] truncate text-sm text-muted">{channel.topic}</p> : null;
  const save = async () => {
    setBusy(true);
    const r = await setTopic(channel.id, text).catch(() => ({ ok: false as const, error: "You're offline. The topic wasn't saved." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setOpen(false);
    router.refresh();
  };
  return (
    <>
      <button
        type="button"
        aria-label={channel.topic ? `Edit the topic: ${channel.topic}` : "Add a topic"}
        onClick={() => {
          setText(channel.topic ?? "");
          setError(null);
          setOpen(true);
        }}
        className="min-w-12 shrink-[9999] truncate rounded-sm text-sm text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
      >
        {channel.topic ?? "Add a topic"}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Edit topic"
        description={`What people should know about ${channel.title} right now.`}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <Input aria-label="Topic" maxLength={250} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} />
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </Dialog>
    </>
  );
}
