"use client";

import type { ChannelKind } from "@spector/core/messages";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { leaveChannel } from "@/server/messages/channel-actions";
import { ConfirmDialog } from "./confirm-dialog";
import { offline } from "./use-messages";

export interface Leaving {
  id: string;
  kind: ChannelKind;
  /** "#vendor-nda". */
  title: string;
  /** Nobody else is in it. */
  alone: boolean;
}

/**
 * Leaves a channel: a public one at once, for anyone can join it again; a private one when you're sure, for only someone
 * in it can add you back. `dialog` goes on the page.
 */
export function useLeaveChannel(onCloseAutoFocus?: (e: Event) => void) {
  const router = useRouter();
  const { channel: open } = useParams<{ channel?: string }>();
  const { notify } = useShell();
  const [asking, setAsking] = useState<Leaving | null>(null);
  const left = (c: Leaving) => {
    notify(`You left ${c.title}`);
    // A private one is closed to you from now on.
    if (c.kind === "private" && c.id === open) router.push("/messages");
    router.refresh();
  };
  const leave = async (c: Leaving) => {
    if (c.kind === "private") return setAsking(c);
    const r = await leaveChannel(c.id).catch(offline("You’re still in the channel."));
    if (r.ok) left(c);
    else notify(r.error, { tone: "danger" });
  };
  const dialog = asking ? (
    <ConfirmDialog
      title={`Leave ${asking.title}?`}
      description={
        asking.alone
          ? "You’re the only one in it. Once you leave, nobody can read it or be added to it again. If you may need it, archive it instead."
          : "It’s private: you won’t be able to read it, and only someone in it can add you back."
      }
      action="Leave channel"
      danger
      run={() => leaveChannel(asking.id)}
      onDone={() => left(asking)}
      onClose={() => setAsking(null)}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  ) : null;
  return { leave, dialog };
}
