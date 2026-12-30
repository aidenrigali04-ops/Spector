"use client";

import { isDirect } from "@spector/core/messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";
import { saveDraft } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import { openDirect } from "@/server/messages/people-actions";
import { draftWaits, heldDraft } from "./drafts";
import { offline } from "./use-messages";

const LINK = "rounded-sm text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";
const LIST = new Intl.ListFormat("en-US");

/**
 * Over the composer of a direct conversation, when somebody it was opened with is in the firm again and isn't in it.
 * Two people go on in the same conversation. A group starts afresh, once everyone it was for is in the firm.
 */
export function BackInFirm({ channel, onDone }: { channel: Pick<ChannelView, "id" | "kind" | "back">; onDone: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, setBusy] = useState(false);
  if (!channel.back) return null;
  const { names, away, people } = channel.back;
  const group = channel.kind === "group_dm";
  const who = `${LIST.format(names)} ${names.length === 1 ? "is" : "are"} back in the firm`;
  const open = async () => {
    setBusy(true);
    const failed = offline(group ? "The new group wasn’t started." : "They weren’t added.");
    // What's typed here goes along, also when it was typed a moment ago.
    if (!draftWaits(channel.id) && heldDraft(channel.id).text) await saveDraft(channel.id, heldDraft(channel.id)).catch(() => undefined);
    const r = await openDirect(people).catch(failed);
    setBusy(false);
    if (!r.ok) return notify(r.error, { tone: "danger" });
    if (r.data === channel.id) onDone();
    else router.push(`/messages/${r.data}`);
    router.refresh();
  };
  return (
    <div className="mx-4 mb-2 flex items-center gap-3 rounded-md border border-line bg-surface py-1.5 pr-1.5 pl-3 text-sm text-ink-2">
      <p className="min-w-0 flex-1 py-1 [overflow-wrap:anywhere]">
        {!group
          ? `${who}. Add them back to this conversation? They’ll see everything in it.`
          : away
            ? `${who}, but not in this group. ${away === 1 ? "One other person" : `${away} other people`} it was for ${away === 1 ? "isn’t" : "aren’t"} in the firm now. You can start a new group once they’re back, or start one without them.`
            : `${who}, but not in this group. Start a new one with everybody? This one stays here to read, for those in it.`}
      </p>
      {group && away ? null : (
        <Button size="sm" loading={busy} onClick={() => void open()}>
          {group ? "Start a new group" : "Add them back"}
        </Button>
      )}
    </div>
  );
}

/** Why nobody can write in a conversation that's closed: "post in it", or "reply in it". */
export function Closed({ channel, what }: { channel: Pick<ChannelView, "kind" | "next">; what: "post" | "reply" }) {
  if (!isDirect(channel.kind)) return what === "post" ? "This channel is archived. Its history stays, and no one can post in it." : "This channel is archived, and no one can reply in it.";
  return (
    <>
      This conversation goes on in a new group.{what === "post" ? " What was said here stays." : ""}{" "}
      {channel.next ? (
        <Link href={`/messages/${channel.next}`} className={LINK}>
          Open the new group
        </Link>
      ) : null}
    </>
  );
}

/** On a group that goes on from another, for those who were in that one. */
export function EarlierMessages({ before }: { before: string }) {
  return (
    <Link href={`/messages/${before}`} className={LINK}>
      Earlier messages
    </Link>
  );
}
