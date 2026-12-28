"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { addPeople, peopleIn } from "@/server/messages/channel-actions";
import type { ChannelView } from "@/server/messages/channel";
import type { Person } from "@/server/messages/panels";
import { PeoplePicker } from "./people-picker";
import { useLoad, Wait } from "./use-load";
import { offline, useMessages } from "./use-messages";

export interface AddPeopleProps {
  channel: Pick<ChannelView, "id" | "kind" | "title">;
  onClose: () => void;
  onAdded?: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

/** What someone who's added gets to see, when that's more than they could already. */
const note = (kind: ChannelView["kind"]): string | undefined =>
  kind === "private" ? "They’ll be able to read everything in it, from the start." : kind === "client" || kind === "matter" ? `Only people who can open the ${kind} are listed.` : undefined;

/** Adds colleagues to a channel: those who aren't in it, and may be. */
export function AddPeople({ channel, onClose, onAdded, onCloseAutoFocus }: AddPeopleProps) {
  const { me } = useMessages();
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const { state, again } = useLoad(peopleIn, channel.id);
  const [chosen, setChosen] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const others = state?.ok ? state.data.others : null;
  const loaded = others !== null;
  useEffect(() => {
    if (loaded) field.current?.focus();
  }, [loaded]);
  const add = async () => {
    if (!chosen.length || busy) return;
    setBusy(true);
    setProblem(null);
    const r = await addPeople(channel.id, chosen.map((p) => p.id)).catch(offline("No one was added."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    onClose();
    onAdded?.();
    router.refresh();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title={`Add people to ${channel.title}`}
      description={note(channel.kind)}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!chosen.length} onClick={() => void add()}>
            Add
          </Button>
        </>
      }
    >
      {others ? (
        <PeoplePicker
          ref={field}
          label="People to add"
          people={others}
          me={me.id}
          chosen={chosen}
          onChange={(next) => {
            setChosen(next);
            setProblem(null);
          }}
          onEnter={() => void add()}
          nobody={(typed) => (typed ? "No one who could be added matches." : "Everyone who could be is in it.")}
        />
      ) : (
        <div className="-mx-5 min-h-64">
          <Wait state={state} again={again} />
        </div>
      )}
      {problem ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Dialog>
  );
}
