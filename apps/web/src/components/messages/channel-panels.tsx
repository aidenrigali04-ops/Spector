"use client";

import { messageDay, messageTime } from "@spector/core/messages";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, Button } from "@/components/ui";
import { channelFiles, channelPins, type Result } from "@/server/messages/actions";
import { FileRow, fileSize, MessageFiles } from "./message-files";
import { MessageBody } from "./message-body";

function useLoad<T>(load: (id: string) => Promise<Result<T>>, channelId: string) {
  const [state, setState] = useState<Result<T> | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void load(channelId)
      .catch((): Result<T> => ({ ok: false, error: "You're offline." }))
      .then((r) => live && setState(r));
    return () => {
      live = false;
    };
  }, [load, channelId, tries]);
  return { state, again: () => setTries((n) => n + 1) };
}

function Wait({ state, again }: { state: Result<unknown> | null; again: () => void }) {
  if (!state) return <p className="px-5 py-6 text-sm text-muted">Loading…</p>;
  return state.ok ? null : (
    <p role="alert" className="flex items-center gap-2 px-5 py-6 text-sm text-danger">
      {state.error}
      <Button variant="link" size="sm" onClick={again}>
        Try again
      </Button>
    </p>
  );
}

interface PanelProps {
  channelId: string;
  me: string;
  timeZone: string;
  now: Date;
}

/** A conversation's pinned messages, newest pin first; each opens where it was said. */
export function PinsPanel({ channelId, me, timeZone, now, onGo }: PanelProps & { onGo: (messageId: string) => void }) {
  const { state, again } = useLoad(channelPins, channelId);
  if (!state?.ok) return <Wait state={state} again={again} />;
  const names = new Map(state.data.authors.map((a) => [a.id, a.name]));
  if (!state.data.messages.length) return <p className="px-5 py-6 text-sm text-muted">Nothing is pinned here. Pin a message from its menu to keep it at hand.</p>;
  return (
    <ul className="flex-1 overflow-y-auto px-5 py-3">
      {state.data.messages.map((m) => {
        const name = (m.authorId && names.get(m.authorId)) || "Former member";
        return (
          <li key={m.id} className="flex gap-2 border-b border-line py-3">
            <Avatar name={name} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[15px] font-semibold text-ink">{name}</span>
                <span className="text-xs text-muted">
                  {messageDay(m.createdAt, now, timeZone)} at {messageTime(m.createdAt, timeZone)}
                </span>
                <Link href={`/messages/${channelId}?m=${m.id}`} onClick={() => onGo(m.id)} className="ml-auto text-sm text-cta-ink hover:underline">
                  Go to message
                </Link>
              </p>
              <MessageBody body={m.body} me={me} />
              {m.files?.length ? <MessageFiles files={m.files} /> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function FilesPanel({ channelId, timeZone, now }: PanelProps) {
  const { state, again } = useLoad(channelFiles, channelId);
  if (!state?.ok) return <Wait state={state} again={again} />;
  if (!state.data.length) return <p className="px-5 py-6 text-sm text-muted">No files here yet. Attach one from the composer, or drop it on the conversation.</p>;
  return (
    <ul className="flex flex-1 flex-col gap-2 overflow-y-auto px-5 py-4">
      {state.data.map((f) => (
        <li key={f.id}>
          <FileRow className="w-[34rem]" file={f} detail={`${f.by}, ${messageDay(f.at, now, timeZone)}, ${fileSize(f.size)}`} />
        </li>
      ))}
    </ul>
  );
}
