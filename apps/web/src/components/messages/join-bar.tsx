"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";
import { joinChannel } from "@/server/messages/channel-actions";
import type { ChannelView } from "@/server/messages/channel";
import { offline } from "./use-messages";

/** Over the composer of a channel you read without being in it. */
export function JoinBar({ channel, onJoined }: { channel: Pick<ChannelView, "id" | "title">; onJoined: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, setBusy] = useState(false);
  const join = async () => {
    setBusy(true);
    const r = await joinChannel(channel.id).catch(offline("You haven't joined it."));
    setBusy(false);
    if (!r.ok) return notify(r.error, { tone: "danger" });
    onJoined();
    router.refresh();
  };
  return (
    <div className="mx-4 mb-2 flex items-center gap-3 rounded-md border border-line bg-surface py-1.5 pr-1.5 pl-3 text-sm text-ink-2">
      <p className="min-w-0 flex-1">You’re reading {channel.title}. Join it to have it in your sidebar, or just post.</p>
      <Button size="sm" loading={busy} onClick={() => void join()}>
        Join channel
      </Button>
    </div>
  );
}
