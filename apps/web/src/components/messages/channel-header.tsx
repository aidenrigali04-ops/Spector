"use client";

import { Briefcase, Building2, Hash, Lock, MessageCircle, Users } from "lucide-react";
import { Avatar } from "@/components/ui";
import { useShell } from "@/components/shell/shell-context";
import type { ChannelView } from "@/server/messages/channel";

/** The conversation's header: its name and topic, the record as a chip (opens the preview), and member faces. */
export function ChannelHeader({ channel }: { channel: ChannelView }) {
  const { openRecord } = useShell();
  const Icon =
    channel.kind === "dm" ? MessageCircle : channel.kind === "group_dm" ? Users : channel.kind === "private" ? Lock : Hash;
  const faces = channel.members.slice(0, 3);
  return (
    <header className="flex h-[53px] shrink-0 items-center gap-3 border-b border-line px-4">
      <h1 className="flex min-w-0 items-center gap-1.5 text-[17px] font-semibold text-ink">
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="truncate">{channel.title.replace(/^#/, "")}</span>
      </h1>
      {channel.record ? (
        <button
          type="button"
          onClick={() => openRecord({ kind: channel.record!.kind, id: channel.record!.id, label: channel.record!.label })}
          className="inline-flex h-6 max-w-56 items-center gap-1 rounded-full border border-line bg-surface px-2 text-xs font-medium text-ink outline-none hover:bg-surface-strong focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Open ${channel.record.label} in the preview`}
        >
          {channel.record.kind === "matter" ? <Briefcase aria-hidden className="size-3.5 text-muted" /> : <Building2 aria-hidden className="size-3.5 text-muted" />}
          <span className="truncate">{channel.record.label}</span>
        </button>
      ) : null}
      {channel.topic ? <p className="min-w-0 truncate text-sm text-muted">{channel.topic}</p> : null}
      <div className="ml-auto flex shrink-0 items-center gap-1.5" aria-label={`${channel.memberCount} ${channel.memberCount === 1 ? "member" : "members"}`} role="img">
        <span aria-hidden className="flex -space-x-1.5">
          {faces.map((m) => (
            <Avatar key={m.id} name={m.name} size="sm" className="ring-2 ring-paper" />
          ))}
        </span>
        <span aria-hidden className="text-sm text-muted">
          {channel.memberCount}
        </span>
      </div>
    </header>
  );
}
