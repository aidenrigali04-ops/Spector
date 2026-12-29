"use client";

import { LEDES_CODE_MAX, ledesGaps, ledesTimekeeperId } from "@spector/core";
import { type ChangeEvent, useId, useState, useTransition } from "react";
import { exportLedes, type LedesKept, type LedesResult } from "@/app/(paper)/(app)/invoices/export-actions";
import { saveFile } from "@/lib/save-file";
import type { LedesSetup } from "@/server/billing/exports";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, DialogClose, Field, Input } from "../ui";

/*
 * An issued invoice as a LEDES 1998B file (M5, Slice 5b), which corporate clients' billing systems take. The first time
 * it asks for what the file needs and Spector doesn't hold; after that it is one click. What the invoice can't say, and
 * a client's system may refuse, is said before the download and stops nothing.
 */
export function LedesDialog({
  invoiceId,
  number,
  setup,
  administers,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  invoiceId: string;
  number: string;
  setup: LedesSetup;
  /** Whether the reader may set the firm's tax ID. */
  administers: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const { notify } = useShell();
  const formId = useId();
  // What is kept, as far as this page knows, and what the fields say.
  const [kept, setKept] = useState<LedesKept>({ taxId: setup.taxId, clientCode: setup.clientCode, matterCode: setup.matterCode });
  const [taxId, setTaxId] = useState(setup.taxId ?? "");
  const [clientCode, setClientCode] = useState(setup.clientCode ?? "");
  const [matterCode, setMatterCode] = useState(setup.matterCode ?? "");
  const [failed, setFailed] = useState<Extract<LedesResult, { ok: false }> | null>(null);
  const [busy, start] = useTransition();
  const says = (field: keyof LedesKept) => (failed?.field === field ? failed.message : undefined);
  const typed = (field: keyof LedesKept, set: (value: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    if (failed?.field === field) setFailed(null);
  };
  const needsOwner = !setup.taxId && !administers;

  const gaps = ledesGaps(setup.lines);
  const time = setup.lines.filter((l) => l.kind === "time").length;
  const linesHave = (n: number) => (time === 1 ? "The time line has" : n === time ? `The ${time} time lines have` : `${n} of the ${time} time lines ${n === 1 ? "has" : "have"}`);
  const keepers = [...new Map(setup.lines.flatMap((l) => (l.kind === "time" && l.timekeeperId ? [[l.timekeeperId, l.timekeeperName ?? "Former member"] as const] : [])))];

  /** Someone changed them since: a field shows the newer value, unless that one didn't change. */
  const show = (now: LedesKept) => {
    if (now.taxId !== kept.taxId) setTaxId(now.taxId ?? "");
    if (now.clientCode !== kept.clientCode) setClientCode(now.clientCode ?? "");
    if (now.matterCode !== kept.matterCode) setMatterCode(now.matterCode ?? "");
    setKept(now);
  };

  const run = () =>
    start(async () => {
      setFailed(null);
      const done = await exportLedes({ invoiceId, taxId: administers ? taxId : null, clientCode, matterCode, was: kept }).catch(
        (): LedesResult => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }),
      );
      if (done.now) show(done.now);
      if (!done.ok) return setFailed(done);
      saveFile(done.name, done.content, "text/plain;charset=us-ascii");
      onOpenChange(false);
      notify(`Exported ${number} as a LEDES file`);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Export LEDES file"
      description="LEDES 1998B, for clients who take invoices through a billing system."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={busy} disabled={needsOwner}>
            Export
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!needsOwner) run();
        }}
      >
        {needsOwner ? <Callout tone="warn" title="The firm's tax ID isn't set">Every LEDES file carries it. An owner or an admin can enter it by exporting this invoice once.</Callout> : null}
        {administers ? (
          <Field label="Firm's tax ID" hint="Kept for every LEDES file the firm makes." error={says("taxId")}>
            {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} invalid={invalid} inputMode="numeric" autoComplete="off" placeholder="12-3456789" value={taxId} onChange={typed("taxId", setTaxId)} />}
          </Field>
        ) : null}
        <Field label="Client ID" hint="The code for this client that their billing system expects, usually in their instructions to outside counsel." error={says("clientCode")}>
          {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} invalid={invalid} maxLength={LEDES_CODE_MAX} autoComplete="off" value={clientCode} onChange={typed("clientCode", setClientCode)} />}
        </Field>
        <Field label="Client's matter number" optional hint="Leave it empty if the client gives none." error={says("matterCode")}>
          {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} invalid={invalid} maxLength={LEDES_CODE_MAX} autoComplete="off" value={matterCode} onChange={typed("matterCode", setMatterCode)} />}
        </Field>
        {gaps.noTask || gaps.noKeeper ? (
          <Callout tone="warn" title="Some clients' systems may refuse this file">
            {[gaps.noTask ? `${linesHave(gaps.noTask)} no task code.` : null, gaps.noKeeper ? `${linesHave(gaps.noKeeper)} no timekeeper.` : null].filter(Boolean).join(" ")}
            {gaps.noTask ? " Codes go on the time, or on the draft before it is finalized." : ""}
          </Callout>
        ) : null}
        {keepers.length ? (
          <div className="flex flex-col gap-1.5 text-sm">
            <p className="text-ink-2">Timekeeper IDs in this file, to register with the client:</p>
            <ul className="flex flex-col gap-0.5">
              {keepers.map(([id, name]) => (
                <li key={id} className="flex justify-between gap-4">
                  <span className="text-ink">{name}</span>
                  <span className="font-mono text-ink-2">{ledesTimekeeperId(id)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {failed && !failed.field ? (
          <p role="alert" className="text-sm text-danger">
            {failed.message}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
