"use client";

import { channelName } from "@spector/core/messages";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button, Dialog, Field, Input, Radios } from "@/components/ui";
import { createChannel } from "@/server/messages/channel-actions";
import type { Person } from "@/server/messages/panels";
import { PeoplePicker } from "./people-picker";
import { offline } from "./use-messages";

/** What a channel will be called, when that isn't what was typed. */
export const nameHint = (typed: string): string | undefined => {
  const name = channelName(typed);
  return name && name !== typed.trim() ? `It will be #${name}.` : undefined;
};

export interface CreateChannelProps {
  /** Everyone in the firm, you among them. */
  people: Person[];
  me: string;
  /** What it could be called. */
  name?: string;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

/** Makes a channel: what it's called and for, who can find it, and who's in it from the start. Then it's opened. */
export function CreateChannel({ people, me, name: suggested = "", onClose, onCloseAutoFocus }: CreateChannelProps) {
  const router = useRouter();
  const [name, setName] = useState(suggested);
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"open" | "private">("open");
  const [chosen, setChosen] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const adding = useId();
  const ready = channelName(name) !== null;
  const create = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    const r = await createChannel({ name, description, isPrivate: kind === "private", people: chosen.map((p) => p.id) }).catch(offline("The channel wasn't made."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    onClose();
    router.push(`/messages/${r.data}`);
    // The sidebar has it from now on.
    router.refresh();
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void create();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Create a channel"
      description="A channel is for one subject: a team, a project, a kind of work. Clients and matters have their own already."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!ready} onClick={() => void create()}>
            Create channel
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name" hint={nameHint(name)} error={problem}>
          {(f) => (
            <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} leading="#" autoFocus autoComplete="off" maxLength={80} placeholder="vendor-ndas" value={name} onChange={(e) => (setName(e.target.value), setProblem(null))} onKeyDown={onEnter} />
          )}
        </Field>
        <Field label="What it’s for" optional>
          {(f) => <Input id={f.id} maxLength={250} autoComplete="off" value={description} onChange={(e) => setDescription(e.target.value)} onKeyDown={onEnter} />}
        </Field>
        <Radios
          aria-label="Who can find it"
          value={kind}
          onValueChange={(v) => setKind(v as typeof kind)}
          options={[
            { value: "open", label: "Public", hint: "Anyone in the firm can find it, read it and join it." },
            { value: "private", label: "Private", hint: "Only the people in it know it’s there." },
          ]}
        />
        <div role="group" aria-labelledby={adding}>
          <p id={adding} className="mb-1.5 text-sm font-medium text-ink">
            Add people<span className="ml-0.5 font-normal text-muted"> Optional</span>
          </p>
          <PeoplePicker quiet label="Add people" people={people.filter((p) => p.id !== me)} me={me} chosen={chosen} onChange={setChosen} nobody={() => "No one in the firm matches."} />
        </div>
      </div>
    </Dialog>
  );
}
