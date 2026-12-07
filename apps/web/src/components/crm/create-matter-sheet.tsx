"use client";

import { nextMatterNumber } from "@specter/core";
import { useId, useRef, useState } from "react";
import { createMatter, type MatterField } from "@/app/(app)/clients/connect-actions";
import { useShell } from "../shell/shell-context";
import { Button, Callout, DialogClose, Field, Input, Select, Sheet } from "../ui";

/*
 * Create matter, from a client's Matters card: a name, the next number in the client's pattern
 * (only a suggestion: firms number matters their own way), the client's practice area and its
 * responsible attorney as the lead. The matter starts in intake, opened today in the firm's zone.
 */

const OFFLINE = "Couldn't reach Specter. Check your connection and try again.";
const NO_PRACTICE = "none";

export interface MatterClient {
  id: string;
  name: string;
  practiceArea: string | null;
  responsibleId: string | null;
}

export function CreateMatterSheet({
  client,
  numbers,
  attorneys,
  practices,
  viewerId,
  open,
  onOpenChange,
  opener,
  onCreated,
}: {
  client: MatterClient;
  /** The client's matter numbers, oldest first: the suggestion follows them. */
  numbers: string[];
  attorneys: { value: string; label: string }[];
  practices: string[];
  viewerId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard goes back to when the sheet closes. */
  opener: React.RefObject<HTMLElement | null>;
  onCreated: () => void;
}) {
  const formId = useId();
  const [saving, setSaving] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Create matter"
      description={client.name}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        if (opener.current?.isConnected) opener.current.focus();
      }}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Create matter
          </Button>
        </>
      }
    >
      {open ? (
        <MatterForm
          id={formId}
          client={client}
          numbers={numbers}
          attorneys={attorneys}
          practices={practices}
          viewerId={viewerId}
          onSaving={setSaving}
          onCreated={onCreated}
        />
      ) : null}
    </Sheet>
  );
}

function MatterForm({
  id,
  client,
  numbers,
  attorneys,
  practices,
  viewerId,
  onSaving,
  onCreated,
}: {
  id: string;
  client: MatterClient;
  numbers: string[];
  attorneys: { value: string; label: string }[];
  practices: string[];
  viewerId: string;
  onSaving: (saving: boolean) => void;
  onCreated: () => void;
}) {
  const { notify } = useShell();
  const [suggested] = useState(() => nextMatterNumber(numbers));
  const lead = (who: string | null) => (who && attorneys.some((a) => a.value === who) ? who : null);
  const [values, setValues] = useState(() => ({
    name: "",
    number: suggested ?? "",
    practice: client.practiceArea ?? NO_PRACTICE,
    // The client's responsible attorney leads, as a rule; else whoever opens it, if they can lead.
    leadId: lead(client.responsibleId) ?? lead(viewerId) ?? "",
  }));
  const [errors, setErrors] = useState<Partial<Record<MatterField, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);
  const numberField = useRef<HTMLInputElement>(null);
  const leadBox = useRef<HTMLDivElement>(null);

  const set = (key: keyof typeof values, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    const field = key === "practice" ? null : key;
    if (field && errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
  };

  const show = (field: MatterField, message: string) => {
    setErrors({ [field]: message });
    // Lead is a select: its button takes the keyboard.
    ({ name: nameField.current, number: numberField.current, leadId: leadBox.current?.querySelector("button") })[field]?.focus();
  };

  const submit = async () => {
    if (busy.current) return;
    if (!values.name.trim()) return show("name", "Give the matter a name.");
    if (!values.number.trim()) return show("number", "Give the matter a number.");
    if (!values.leadId) return show("leadId", "Choose who leads the matter.");
    busy.current = true;
    onSaving(true);
    setFailed(null);
    try {
      const result = await createMatter({
        clientId: client.id,
        name: values.name,
        number: values.number,
        practiceArea: values.practice === NO_PRACTICE ? null : values.practice,
        leadId: values.leadId,
      });
      if (result.ok) {
        notify("Matter created");
        onCreated();
      } else if (result.field) show(result.field, result.message);
      else setFailed(result.message);
    } catch {
      setFailed(OFFLINE);
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  // The client's practice area is offered even when the firm's list no longer has it.
  const practiceOptions = [
    { value: NO_PRACTICE, label: "None" },
    ...[...new Set([...practices, ...(client.practiceArea ? [client.practiceArea] : [])])].sort((a, b) => a.localeCompare(b)).map((p) => ({ value: p, label: p })),
  ];

  return (
    <form
      id={id}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.defaultPrevented) {
          e.preventDefault();
          void submit();
        }
      }}
      className="flex flex-col gap-5"
    >
      {failed ? <Callout tone="danger">{failed}</Callout> : null}
      <Field label="Name" error={errors.name}>
        {(ids) => (
          <Input
            ref={nameField}
            id={ids.id}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            maxLength={200}
            autoComplete="off"
            autoFocus
          />
        )}
      </Field>
      <Field
        label="Number"
        error={errors.number}
        hint={suggested ? "Next in this client's numbering. You can change it." : "This client has no matters to number from yet."}
      >
        {(ids) => (
          <Input
            ref={numberField}
            id={ids.id}
            value={values.number}
            onChange={(e) => set("number", e.target.value)}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            className="tabular-nums"
          />
        )}
      </Field>
      <Field label="Practice area">{(ids) => <Select id={ids.id} value={values.practice} onValueChange={(v) => set("practice", v)} options={practiceOptions} />}</Field>
      <div ref={leadBox}>
        <Field label="Lead" error={errors.leadId}>
          {(ids) => (
            <Select
              id={ids.id}
              value={values.leadId}
              onValueChange={(v) => set("leadId", v)}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              options={attorneys.map((a) => ({ value: a.value, label: a.label, hint: a.value === viewerId ? "You" : undefined }))}
            />
          )}
        </Field>
      </div>
    </form>
  );
}
