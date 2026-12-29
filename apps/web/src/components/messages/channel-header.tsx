"use client";

import { isDirect, searchPart } from "@spector/core/messages";
import { Briefcase, Building2, Hash, Lock, MessageCircle, Search, Users } from "lucide-react";
import { useState } from "react";
import { Avatar, IconButton } from "@/components/ui";
import { useShell } from "@/components/shell/shell-context";
import type { ChannelView } from "@/server/messages/channel";
import { TopicDialog, type DetailsTab } from "./channel-details";
import { Back } from "./phone";
import { useSearch } from "./search-box";
import { SpectorMenu } from "./spector-menu";

/**
 * The conversation's header: its name and its people's faces, which open its details, its topic, the record as a chip
 * (opens the preview), and a search of it.
 */
export function ChannelHeader({
  channel,
  onDetails,
  onActionItems,
}: {
  channel: ChannelView;
  onDetails: (tab: DetailsTab) => void;
  /** Has Spector look for what's still to be done here, where it can. */
  onActionItems?: () => void;
}) {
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
        <h1 className="flex min-w-0 text-[17px] font-semibold text-ink @max-[36rem]:basis-0 @max-[36rem]:grow">
          <button
            type="button"
            title="See the details"
            onClick={() => onDetails(isDirect(channel.kind) ? "members" : "about")}
            className="-mx-1.5 flex h-8 min-w-0 items-center gap-1.5 rounded-md px-1.5 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon aria-hidden className="size-4 shrink-0 text-muted" />
            <span className="truncate">{channel.title.replace(/^#/, "")}</span>
          </button>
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
        <button
          type="button"
          title={channel.memberCount === 1 ? "1 member" : `${channel.memberCount} members`}
          onClick={() => onDetails("members")}
          className="ml-auto flex h-8 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-sm text-muted outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span aria-hidden className="flex gap-0.5">
            {faces.map((m) => (
              <Avatar key={m.id} name={m.name} size="sm" className="ring-2 ring-paper" />
            ))}
          </span>
          {channel.memberCount}
          <span className="sr-only">{channel.memberCount === 1 ? " member" : " members"}</span>
        </button>
        <SpectorMenu choices={onActionItems ? [{ name: "Find action items", does: onActionItems }] : []} />
        <IconButton label="Search in this conversation" onClick={() => openSearch(`${searchPart({ key: "in", value: searchName(channel), quoted: false, not: false })} `)} className="-mr-1.5">
          <Search />
        </IconButton>
      </div>
    </header>
  );
}

/** A conversation as a search names it: "#vendor-nda", "@Rachel Torres", or "me" for your own. */
const searchName = ({ kind, title }: ChannelView): string => (!isDirect(kind) ? title : title.endsWith(" (you)") ? "me" : `@${title}`);

/** The topic, set from here by anyone who may post. */
function Topic({ channel }: { channel: ChannelView }) {
  const [open, setOpen] = useState(false);
  if (isDirect(channel.kind) || !channel.canPost) return channel.topic ? <p className="min-w-0 shrink-[9999] truncate text-sm text-muted">{channel.topic}</p> : null;
  return (
    <>
      <button
        type="button"
        aria-label={channel.topic ? `Edit the topic: ${channel.topic}` : "Add a topic"}
        onClick={() => setOpen(true)}
        className="min-w-12 shrink-[9999] truncate rounded-sm text-sm text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
      >
        {channel.topic ?? "Add a topic"}
      </button>
      {open ? <TopicDialog channel={channel} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
