"use client";

import { messageFullTime, type MessageRow } from "@spector/core/messages";
import { Dialog } from "@/components/ui";
import { loadVersions } from "@/server/messages/records-actions";
import { MessageBody } from "./message-body";
import type { DialogProps } from "./message-dialogs";
import { useLoad, Wait } from "./use-load";
import { useMessages } from "./use-messages";

/** What an edited message says, and everything it said before. */
export function VersionsDialog({ message: m, onClose, onCloseAutoFocus }: DialogProps) {
  const { me, now, timeZone, channels } = useMessages();
  const { state, again } = useLoad(loadVersions, m.id);
  const version = ({ body, records }: Pick<MessageRow, "body" | "records">, at: string, is: string | null) => (
    <li key={at} className="border-t border-line px-5 py-3">
      <p className="mb-0.5 text-xs text-muted">
        {is ? <span className="font-medium text-ink-2">{is}, </span> : null}
        <time dateTime={at}>{messageFullTime(at, now, timeZone)}</time>
      </p>
      <MessageBody body={body} me={me.id} channels={channels} records={records} />
    </li>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Earlier versions"
      description="Only its author, and the firm’s owners and admins, can see what a message said before."
      width={560}
    >
      {state?.ok ? (
        <ol tabIndex={0} aria-label="Versions, the latest first" className="scroll-quiet -mx-5 -mb-4 max-h-[60vh] overflow-y-auto border-b border-line outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          {version(m, m.editedAt ?? m.createdAt, "Now")}
          {state.data.map((v, i) => version(v, v.at, i === state.data.length - 1 ? "First sent" : null))}
        </ol>
      ) : (
        <div className="-mx-5">
          <Wait state={state} again={again} />
        </div>
      )}
    </Dialog>
  );
}
