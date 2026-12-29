"use client";

import { calendarDate } from "@spector/core";
import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { meetingChannel, postMeeting } from "@/app/(paper)/(app)/meetings/channel-actions";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MeetingChannel } from "@/server/meetings/channel";
import type { MeetingDetail } from "@/server/meetings/queries";

/** No answer came, and the message may be there. Sent again as it is, it can't be there twice. */
const UNSURE = "We couldn't tell whether it was posted. Try again: it won't be posted twice.";

/** Posts the meeting's link to its matter's channel, or its client's, with a few words of the person's own. Never a note. */
export function PostToChannel({ meeting: m, viewerId, actionClass, subClass }: { meeting: MeetingDetail; viewerId: string; actionClass: string; subClass: string }) {
  const { notify } = useShell();
  const [channel, setChannel] = useState<MeetingChannel | null>(null);
  const [words, setWords] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** It may have gone as it is, so its words stay as they are until that's known. */
  const [unsure, setUnsure] = useState(false);
  const [opening, open] = useTransition();
  const [posting, post] = useTransition();
  /** The message's own id: the same one when it's tried again, so it can't be posted twice. */
  const send = useRef("");
  const of = m.matter ? "matter" : m.client ? "client" : null;

  const start = () =>
    open(async () => {
      const r = await meetingChannel(m.id).catch(() => ({ ok: false as const, message: "You're offline. Try again when you're back." }));
      if (!r.ok) return notify(r.message, { tone: "danger" });
      send.current = crypto.randomUUID();
      setError(null);
      setUnsure(false);
      setChannel(r.channel);
    });
  const submit = () =>
    post(async () => {
      if (!channel) return;
      setError(null);
      const sent = { from: viewerId, channel: channel.id, words, link: `${location.origin}/meetings/${m.id}`, send: send.current };
      const r = await postMeeting(m.id, sent).catch(() => ({ ok: false as const, message: UNSURE, unsure: true as const }));
      if (!r.ok) {
        // Refused after a try that may have gone: that one is still open.
        if (r.unsure) setUnsure(true);
        return setError(r.unsure ? UNSURE : r.message);
      }
      setChannel(null);
      setWords("");
      notify(`Posted to #${r.channel.name}`);
    });

  return (
    <>
      <button type="button" className={actionClass} disabled={!of || opening} onClick={start}>
        <MessageSquare aria-hidden className={cn("mt-0.5 size-4 shrink-0", of ? "text-ink-2" : "text-muted")} />
        <span className={cn("text-[13px] font-medium", !of && "text-muted")}>
          {of ? `Post to the ${of}'s channel` : "Post to a channel"}
          <span className={subClass}>{of ? "A link to this meeting, for your team. Notes stay here." : "File the meeting first: it goes to its matter's channel."}</span>
        </span>
      </button>
      <Dialog
        open={channel !== null}
        onOpenChange={(to) => {
          if (!to && !posting) setChannel(null);
        }}
        title={channel ? `Post to #${channel.name}` : ""}
        description="Your team gets a link that opens this meeting. No note is posted."
      >
        {channel ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {channel.posted ? (
              <p className="text-sm text-ink-2">
                {channel.posted.by} posted it there on {calendarDate(new Date(channel.posted.at), m.timeZone)}.{" "}
                <Link href={`/messages/${channel.id}?m=${channel.posted.messageId}`} className="text-cta-ink underline underline-offset-2">
                  See the message
                </Link>
              </p>
            ) : null}
            {channel.canPost ? (
              <>
                {channel.notForAll ? <p className="text-sm text-ink-2">This meeting comes from an event that not everyone here can open. The link opens only for those who can.</p> : null}
                <label className="flex flex-col gap-1 text-sm font-medium text-ink">
                  Message (optional)
                  <Textarea rows={3} value={words} readOnly={unsure} maxLength={4_000} placeholder="What should they know?" onChange={(e) => setWords(e.currentTarget.value)} />
                </label>
              </>
            ) : (
              <p className="text-sm text-ink-2">{channel.archived ? "This channel is archived, so no one can post in it." : "You can't post in this channel."}</p>
            )}
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" disabled={posting} onClick={() => setChannel(null)}>
                {channel.canPost ? "Cancel" : "Close"}
              </Button>
              {channel.canPost ? (
                <Button type="submit" variant="primary" loading={posting}>
                  {unsure ? "Try again" : channel.posted ? "Post again" : "Post"}
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </Dialog>
    </>
  );
}
