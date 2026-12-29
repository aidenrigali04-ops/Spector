"use client";

import { TEMPLATE_CATEGORIES, TEMPLATE_CATEGORY_LABELS, type TemplateCategory } from "@spector/core/agreements";
import { Ban, BellRing, Copy, FileCheck2, FolderMinus, LayoutTemplate, MoreHorizontal, Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import { takeEngagementOffMatter } from "@/app/(paper)/(app)/agreements/onboarding-actions";
import type { AgreementDetail } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, Field, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Select, Textarea } from "../ui";

/*
 * The agreement page's More menu, as PandaDoc's: remind, the signed copy, duplicate, save as a template, and the
 * lawyer's ways back (revert to a draft, void). Each runs the same registry action the chat proposes. A signed
 * engagement that was filed on its matter from the intake queue can come off it again, by a person only.
 */

const open = (status: AgreementDetail["status"]) => status === "sent" || status === "viewed";

export function AgreementMenu({
  agreement: a,
  viewOnly = false,
  filed = null,
  onReminded,
  settle,
}: {
  agreement: AgreementDetail;
  /** The reader can only look at it: its copy is theirs to open, and nothing else here is. */
  viewOnly?: boolean;
  /** The onboarding of one filed on its matter from the intake queue, when the reader may take it off. */
  filed?: string | null;
  onReminded: () => void;
  /** A draft's text still being saved goes in first, so a template made from it has it. */
  settle?: () => Promise<boolean>;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [dialog, setDialog] = useState<"void" | "revert" | "template" | "unfile" | null>(null);
  const lawyer = a.canSend;

  const remind = async () => {
    const r = await agreementAction("remind_agreement", { agreement_id: a.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    const n = (r.data as { reminded: number }).reminded;
    notify(n === 1 ? "1 reminder is ready to pass on" : `${n} reminders are ready to pass on`);
    router.refresh();
    onReminded();
  };
  const duplicate = async () => {
    const r = await agreementAction("duplicate_agreement", { agreement_id: a.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made a copy of “${a.title}”`);
    router.push(`/agreements/${(r.data as { agreement_id: string }).agreement_id}`);
  };
  const remove = async () => {
    const r = await agreementAction("delete_agreement", { agreement_id: a.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Moved “${a.title}” to the trash`);
    router.push("/agreements");
  };

  // Those it waits on now, by the database's turn rule. Someone at the firm signs in Spector, so there's nothing to
  // remind them by: only those outside it.
  const waitingOn = a.recipients.filter((r) => r.turn && !r.in_app);
  const copy =
    a.status !== "draft" ? (
      <MenuItem onSelect={() => window.open(`/agreements/${a.id}/certificate`, "_blank", "noopener")}>
        <FileCheck2 aria-hidden />
        {a.status === "completed" ? "Signed copy and certificate" : "Copy and audit trail"}
      </MenuItem>
    ) : null;
  if (viewOnly) {
    return copy ? (
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" aria-label="More actions" className="px-2">
            <MoreHorizontal aria-hidden />
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="min-w-56">
          {copy}
        </MenuContent>
      </Menu>
    ) : null;
  }
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" aria-label="More actions" className="px-2">
            <MoreHorizontal aria-hidden />
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="min-w-56">
          {lawyer && open(a.status) && waitingOn.length > 0 ? (
            <MenuItem onSelect={remind}>
              <BellRing aria-hidden />
              Remind {waitingOn.length === 1 ? waitingOn[0]!.name : `${waitingOn.length} signers`}
            </MenuItem>
          ) : null}
          {copy}
          <MenuItem onSelect={duplicate}>
            <Copy aria-hidden />
            Duplicate
          </MenuItem>
          <MenuItem
            onSelect={async () => {
              if (settle && !(await settle())) {
                notify("The latest text isn't saved yet. Try again in a moment.");
                return;
              }
              setDialog("template");
            }}
          >
            <LayoutTemplate aria-hidden />
            Save as template
          </MenuItem>
          {filed && a.matter_id ? (
            <MenuItem onSelect={() => setDialog("unfile")}>
              <FolderMinus aria-hidden />
              Take it off its matter
            </MenuItem>
          ) : null}
          {lawyer && a.status !== "draft" && a.status !== "completed" ? (
            <>
              <MenuSeparator />
              <MenuItem onSelect={() => setDialog("revert")}>
                <Undo2 aria-hidden />
                Revert to draft
              </MenuItem>
              {open(a.status) ? (
                <MenuItem onSelect={() => setDialog("void")} destructive>
                  <Ban aria-hidden />
                  Void
                </MenuItem>
              ) : null}
            </>
          ) : null}
          <MenuSeparator />
          <MenuItem onSelect={remove} destructive>
            <Trash2 aria-hidden />
            Move to trash
          </MenuItem>
        </MenuContent>
      </Menu>
      {dialog === "void" ? <VoidDialog agreement={a} onClose={() => setDialog(null)} /> : null}
      {dialog === "revert" ? <RevertDialog agreement={a} onClose={() => setDialog(null)} /> : null}
      {dialog === "template" ? <SaveAsTemplateDialog agreement={a} onClose={() => setDialog(null)} /> : null}
      {dialog === "unfile" && filed && a.matter_id ? <UnfileDialog agreement={a} filed={filed} matterId={a.matter_id} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

/** Filed on the wrong matter: off it, and back to the letters that need one. */
function UnfileDialog({ agreement: a, filed, matterId, onClose }: { agreement: AgreementDetail; filed: string; matterId: string; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = () =>
    start(async () => {
      setError(null);
      const r = await takeEngagementOffMatter(filed, matterId).catch(() => ({ ok: false as const, message: "Couldn't reach Spector. Check your connection and try again." }));
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify("Taken off the matter. It needs one again.");
      router.push("/agreements");
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Take it off its matter?"
      description="It goes back to “Signed, needs a matter” on Agreements' home, to be filed on the right one. What was signed doesn't change."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={go}>
            Take it off
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-2">
        The steps it added to {a.matter_number} {a.matter_title} that nobody has finished go too, and the matter&apos;s engagement goes back to
        what it said before. If the matter has opened since, it stays open.
      </p>
      {error ? (
        <div className="mt-3">
          <Callout tone="danger" title="Not taken off">
            {error}
          </Callout>
        </div>
      ) : null}
    </Dialog>
  );
}

/** Void, saying why: the reason stays with the firm, and anyone who had a link is told it's withdrawn. */
function VoidDialog({ agreement: a, onClose }: { agreement: AgreementDetail; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const told = new Set(a.outbox.filter((m) => m.kind === "request" && m.handled_at).map((m) => m.to_email)).size;
  const go = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("void_agreement", { agreement_id: a.id, reason });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(`Voided “${a.title}”`);
      router.refresh();
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Void this agreement?"
      description="Its signing links stop working, and nobody else can sign it. To change it and send it again instead, revert it to a draft."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" loading={busy} disabled={!reason.trim()} onClick={go}>
            Void
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Why" hint="For the firm's record. Signers aren't shown it.">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              value={reason}
              maxLength={500}
              rows={3}
              autoFocus
              placeholder="The terms changed after our call"
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <p className="text-sm text-ink-2">
          {told === 0
            ? "Nobody has been sent a link yet, so there's nobody to tell."
            : told === 1
              ? "The one person who has a link gets a notice to pass on."
              : `The ${told} people who have a link each get a notice to pass on.`}
        </p>
        {error ? (
          <Callout tone="danger" title="Not voided">
            {error}
          </Callout>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Back to a draft to change it: says what is cleared first. */
function RevertDialog({ agreement: a, onClose }: { agreement: AgreementDetail; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const signed = a.recipients.filter((r) => r.status === "signed" || r.status === "approved");
  const go = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("revert_agreement", { agreement_id: a.id });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify("Back to a draft. Send it again when it's ready.");
      router.refresh();
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Revert to a draft?"
      description="You can change it and send it again. Every signing link sent for it stops working."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={signed.length > 0 ? "destructive" : "primary"} loading={busy} onClick={go}>
            Revert to draft
          </Button>
        </>
      }
    >
      {signed.length > 0 ? (
        <Callout tone="warn" title={signed.length === 1 ? "A signature is cleared" : `${signed.length} signatures are cleared`}>
          {signed.map((r) => r.name).join(" and ")} will have to sign again.
        </Callout>
      ) : null}
      {error ? (
        <div className="mt-3">
          <Callout tone="danger" title="Not reverted">
            {error}
          </Callout>
        </div>
      ) : null}
    </Dialog>
  );
}

/**
 * The agreement's text as a firm template, signed by the parties its recipients sign as: the people stay with the
 * agreement, their parts become the template's parties. Values aren't kept: the variables stay variables.
 */
function SaveAsTemplateDialog({ agreement: a, onClose }: { agreement: AgreementDetail; onClose: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [name, setName] = useState(a.title.slice(0, 120));
  const [category, setCategory] = useState<TemplateCategory>("engagement");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("save_agreement_as_template", { agreement_id: a.id, name, category, description });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(`Saved “${name.trim()}” to the firm's templates`);
      router.push(`/agreements/templates/${(r.data as { template_id: string }).template_id}`);
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="Save as a template"
      description="Its text and fields become a firm template. The people stay with this agreement: who they sign as becomes the template's parties."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={go}>
            Save template
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) go();
        }}
      >
        <Field label="Name" error={error ?? undefined}>
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
          )}
        </Field>
        <Field label="Category">
          {({ id }) => (
            <Select
              id={id}
              value={category}
              onValueChange={(v) => setCategory(v as TemplateCategory)}
              options={TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] }))}
            />
          )}
        </Field>
        <Field label="Description" optional>
          {({ id }) => <Textarea id={id} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} />}
        </Field>
      </form>
    </Dialog>
  );
}
