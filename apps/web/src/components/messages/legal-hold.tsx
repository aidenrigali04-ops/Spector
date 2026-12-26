"use client";

import { yearDate } from "@spector/core";
import { Scale } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog, Field, Textarea } from "@/components/ui";
import { useViewer } from "@/components/viewer";
import type { Hold, MatterRecords } from "@/server/messages/holds";
import { loadMatterRecords, placeHold, releaseHold } from "@/server/messages/records-actions";
import type { Result } from "@/server/messages/write";
import { useLoad, Wait } from "./use-load";
import { offline } from "./use-messages";

export interface MatterDialogProps {
  matterId: string;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

const some = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
/** "1,204 messages and 37 files". */
export const contents = ({ messages, files }: { messages: number; files: number }) => `${some(messages, "message")} and ${some(files, "file")}`;

/** Places a matter on legal hold, or says why it's on one and releases it. For the firm's owners and admins. */
export function LegalHoldDialog({ matterId, onClose, onCloseAutoFocus, onChanged }: MatterDialogProps & { onChanged: () => void }) {
  const { state, again } = useLoad(loadMatterRecords, matterId);
  const { notify } = useShell();
  const [releasing, setReleasing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (write: () => Promise<Result<unknown>>, done: string) => {
    setBusy(true);
    setProblem(null);
    const r = await write().catch(offline("Nothing changed."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    notify(done);
    onClose();
    onChanged();
  };
  const shell = { onClose, onCloseAutoFocus, busy, problem };
  if (!state?.ok)
    return (
      <Frame {...shell} title="Legal hold">
        <div className="-mx-5">
          <Wait state={state} again={again} />
        </div>
      </Frame>
    );
  const m = state.data;
  const channel = m.channel ? `#${m.channel.name}` : "the matter’s channel";
  if (!m.hold) return <Place {...shell} matter={m} channel={channel} onPlace={(why) => void run(() => placeHold(matterId, why), `${m.name} is on legal hold`)} />;
  if (releasing)
    return (
      <Frame
        {...shell}
        title="Release the legal hold?"
        description={`Messages and files in ${channel} can be deleted again. If there’s a limit on how long they’re kept, it starts deleting there a day from now.`}
        footer={
          <>
            <Button onClick={() => setReleasing(false)}>Cancel</Button>
            <Button variant="destructive" loading={busy} onClick={() => void run(() => releaseHold(matterId), `The legal hold on ${m.name} was released`)}>
              Release hold
            </Button>
          </>
        }
      />
    );
  return (
    <Frame
      {...shell}
      title={`${m.name} is on legal hold`}
      description={`Nothing in ${channel} can be deleted, by anyone or by a time limit, and neither can the matter.`}
      footer={
        <>
          <Button variant="danger" className="mr-auto" onClick={() => setReleasing(true)}>
            Release hold
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <Why hold={m.hold} />
    </Frame>
  );
}

type FrameProps = Pick<MatterDialogProps, "onClose" | "onCloseAutoFocus"> & { title: string; description?: string; footer?: React.ReactNode; busy: boolean; problem: string | null; children?: React.ReactNode };

function Frame({ onClose, onCloseAutoFocus, busy, problem, children, ...props }: FrameProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()} onCloseAutoFocus={onCloseAutoFocus} {...props}>
      {children || problem ? (
        <>
          {children}
          {problem ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              {problem}
            </p>
          ) : null}
        </>
      ) : null}
    </Dialog>
  );
}

function Why({ hold }: { hold: Hold }) {
  const { firm } = useViewer();
  return (
    <figure className="rounded-md border border-line bg-surface px-4 py-3">
      <blockquote className="text-sm whitespace-pre-line text-ink [overflow-wrap:anywhere]">{hold.reason}</blockquote>
      <figcaption className="mt-1 text-xs text-muted">
        {hold.placedBy ?? "Former member"}, {yearDate(new Date(hold.placedAt), new Date(), firm.timezone)}
      </figcaption>
    </figure>
  );
}

function Place({ matter: m, channel, onPlace, ...shell }: Pick<FrameProps, "onClose" | "onCloseAutoFocus" | "busy" | "problem"> & { matter: MatterRecords; channel: string; onPlace: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState(false);
  const missing = asked && !reason.trim();
  return (
    <Frame
      {...shell}
      title="Place a legal hold"
      description={`Nothing in ${channel} can be deleted until you release the hold, by anyone or by a time limit, and neither can the matter.`}
      footer={
        <>
          <Button onClick={shell.onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={shell.busy}
            onClick={() => {
              setAsked(true);
              if (reason.trim()) onPlace(reason.trim());
            }}
          >
            Place hold
          </Button>
        </>
      }
    >
      <Field label="Why" hint="Everyone who can open the matter can read this." error={missing ? "Say why, for whoever reads this later." : undefined}>
        {(f) => (
          <Textarea
            id={f.id}
            aria-describedby={f.describedBy}
            invalid={f.invalid}
            maxLength={500}
            placeholder="For example: litigation expected with the landlord"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <p className="mt-3 text-sm text-ink-2">
        {m.channel ? `It covers the ${contents(m.channel)} there now, and whatever is added.` : "It covers whatever is said there."} It doesn’t cover direct messages, documents or email.
      </p>
    </Frame>
  );
}

/** Under a channel's header while its matter is on hold: why, and the way to change it for those who may. */
export function HoldBanner({ hold, matterId, manage }: { hold: Hold; matterId: string; manage: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-warn-line bg-warn-soft px-4 py-1.5 text-sm text-ink">
      <Scale aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <p className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="font-medium">On legal hold: messages and files here can’t be deleted.</span> {hold.reason}
      </p>
      {manage ? (
        <Button variant="link" size="sm" onClick={() => setOpen(true)}>
          Manage
        </Button>
      ) : null}
      {open ? <LegalHoldDialog matterId={matterId} onClose={() => setOpen(false)} onChanged={() => router.refresh()} /> : null}
    </div>
  );
}
