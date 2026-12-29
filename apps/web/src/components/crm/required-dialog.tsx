"use client";

import { checkProperty, FEE_TERMS, REQUIRABLE_PROPERTIES, REQUIRED_MESSAGE, type RequirableProperty } from "@spector/core";
import { useContext, useId, useRef, useState } from "react";
import { fillAndMove, type FillResult, type FillValues } from "@/app/(paper)/(app)/matters/actions";
import { ShellContext } from "../shell/shell-context";
import { Button, Callout, Dialog, DialogClose, Field, Input, Select } from "../ui";
import { joinedText } from "./lead-words";
import type { PropertyChoices } from "./properties";

/*
 * A stage that needs a property before a matter moves in asks for it here: only what's missing, in
 * the order the record lists them. Save and move saves each, then moves the matter. The record and
 * the board ask the same way.
 */

const LABEL = Object.fromEntries(REQUIRABLE_PROPERTIES.map((p) => [p.value, p.label])) as Record<RequirableProperty, string>;
const OFFLINE = "Couldn't save. Check your connection and try again.";

/** What a stage asked for, and from where the matter was moving. */
export interface RequiredAsk {
  /** Counts the times the dialog opened, so each opening starts empty. */
  key: number;
  stage: { id: string; name: string };
  missing: RequirableProperty[];
  /** The stage the matter was in when the person moved it. */
  expected: string | null;
}

/** How a Save and move ended, when it didn't move the matter or ask for more: the place that moved it says why. */
export type Refused = Exclude<FillResult, { ok: true } | { reason: "invalid" } | { reason: "required" }>;

export function RequiredDialog({
  matter,
  ask,
  choices,
  onAsk,
  onClose,
  onMoved,
  onRefused,
  returnTo,
}: {
  matter: { id: string; name: string };
  ask: RequiredAsk | null;
  choices: PropertyChoices;
  /** The stage asks for more than before (its rules changed meanwhile): the fields follow. */
  onAsk: (missing: RequirableProperty[]) => void;
  onClose: () => void;
  onMoved: (stage: string) => void;
  onRefused: (result: Refused) => void;
  /** The stage that asked: the keyboard goes back to it. */
  returnTo: () => HTMLElement | null;
}) {
  const formId = useId();
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title={ask ? `Move to ${ask.stage.name}` : ""}
      description={ask ? `Fill these in to move ${matter.name} to ${ask.stage.name}.` : undefined}
      onCloseAutoFocus={(e) => {
        const back = returnTo();
        if (back?.isConnected) {
          e.preventDefault();
          back.focus();
        }
      }}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={saving}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Save and move
          </Button>
        </>
      }
    >
      {ask ? (
        <RequiredForm
          key={ask.key}
          id={formId}
          matter={matter}
          ask={ask}
          choices={choices}
          onSaving={setSaving}
          onAsk={onAsk}
          onMoved={onMoved}
          onRefused={onRefused}
        />
      ) : null}
    </Dialog>
  );
}

function RequiredForm({
  id,
  matter,
  ask,
  choices,
  onSaving,
  onAsk,
  onMoved,
  onRefused,
}: {
  id: string;
  matter: { id: string; name: string };
  ask: RequiredAsk;
  choices: PropertyChoices;
  onSaving: (saving: boolean) => void;
  onAsk: (missing: RequirableProperty[]) => void;
  onMoved: (stage: string) => void;
  onRefused: (result: Refused) => void;
}) {
  const shell = useContext(ShellContext);
  const [values, setValues] = useState<FillValues>({});
  const [errors, setErrors] = useState<Partial<Record<RequirableProperty, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const set = (property: RequirableProperty, value: string) => {
    setValues((v) => ({ ...v, [property]: value }));
    if (errors[property]) {
      setErrors((all) => {
        const next = { ...all };
        delete next[property];
        return next;
      });
    }
  };

  /** The keyboard goes to the first field that needs fixing. */
  const focusFirst = (wrong: Partial<Record<RequirableProperty, string>>) => {
    const first = ask.missing.find((p) => wrong[p]);
    if (!first) return;
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(`[data-property="${first}"] :is(input, button)`)?.focus());
  };

  const check = () => {
    const wrong: Partial<Record<RequirableProperty, string>> = {};
    for (const property of ask.missing) {
      const value = values[property]?.trim() ?? "";
      if (!value) {
        wrong[property] = REQUIRED_MESSAGE[property];
        continue;
      }
      const checked = checkProperty("matter", property, value);
      if (!checked.ok) wrong[property] = checked.message;
    }
    return wrong;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    setFailed(null);
    const wrong = check();
    if (Object.keys(wrong).length) {
      setErrors(wrong);
      focusFirst(wrong);
      return;
    }
    busy.current = true;
    onSaving(true);
    let result: FillResult;
    try {
      const asked = Object.fromEntries(ask.missing.map((p) => [p, values[p]?.trim() ?? ""])) as FillValues;
      result = await fillAndMove({ id: matter.id, stageId: ask.stage.id, expectedStageId: ask.expected, values: asked });
    } catch {
      result = { ok: false, reason: "failed" };
    } finally {
      busy.current = false;
      onSaving(false);
    }

    // They're on the team whether or not the matter moved.
    if (result.joined) shell?.notify(joinedText(result.joined));
    if (result.ok) return onMoved(ask.stage.name);
    switch (result.reason) {
      case "invalid":
        setErrors(result.errors);
        focusFirst(result.errors);
        return;
      case "required":
        // The stage asks for something else as well now; what's typed stays.
        onAsk(result.missing);
        return;
      case "failed":
        setFailed(OFFLINE);
        return;
      default:
        onRefused(result);
    }
  };

  return (
    <form id={id} ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
      {ask.missing.map((property) => (
        <RequiredField key={property} property={property} value={values[property] ?? ""} error={errors[property]} choices={choices} onChange={(v) => set(property, v)} />
      ))}
      {failed ? (
        <Callout tone="danger" title="The matter didn't move.">
          {failed}
        </Callout>
      ) : null}
    </form>
  );
}

function RequiredField({
  property,
  value,
  error,
  choices,
  onChange,
}: {
  property: RequirableProperty;
  value: string;
  error?: string;
  choices: PropertyChoices;
  onChange: (value: string) => void;
}) {
  const listId = useId();
  return (
    <div data-property={property}>
    <Field label={LABEL[property]} error={error}>
      {(ids) => {
        switch (property) {
          case "fee_terms":
            return (
              <Select
                id={ids.id}
                value={value}
                onValueChange={onChange}
                options={FEE_TERMS}
                placeholder="Choose fee terms"
                invalid={ids.invalid}
                aria-describedby={ids.describedBy}
              />
            );
          case "lead_id":
          case "originating_id":
            return (
              <Select
                id={ids.id}
                value={value}
                onValueChange={onChange}
                options={choices.attorneys}
                placeholder="Choose someone"
                invalid={ids.invalid}
                aria-describedby={ids.describedBy}
              />
            );
          default:
            return (
              <>
                <Input
                  id={ids.id}
                  value={value}
                  onChange={(e) => onChange(e.target.value)}
                  aria-invalid={ids.invalid || undefined}
                  aria-describedby={ids.describedBy}
                  autoComplete="off"
                  list={property === "practice_area" && choices.practices.length ? listId : undefined}
                />
                {property === "practice_area" && choices.practices.length ? (
                  <datalist id={listId}>
                    {choices.practices.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                ) : null}
              </>
            );
        }
      }}
    </Field>
    </div>
  );
}
