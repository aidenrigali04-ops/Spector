"use client";

import { Copy, Power, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { duplicateForm, removeForm, turnOff } from "@/app/(paper)/(app)/clients/form-actions";
import type { FirmForm, FormResult } from "@/server/intake-forms";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, DialogClose, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui";

/*
 * What else can be done with a form, from its row or its own page: copy it, stop offering it, delete it. The two that
 * change what people outside the firm get are asked about first.
 */

export const OFFLINE = { ok: false as const, message: "Couldn't reach Spector. Check your connection and try again." };

type Asking = "off" | "delete" | null;

export function FormMenu({ form, children, onGone }: { form: Pick<FirmForm, "id" | "name" | "live" | "general" | "answers">; children: ReactNode; /** It's deleted: leave its page. */ onGone?: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, startTransition] = useTransition();
  const run = (what: () => Promise<FormResult>, said: string, then?: () => void) =>
    startTransition(async () => {
      const r = await what().catch(() => OFFLINE);
      setAsking(null);
      if (!r.ok) return notify(r.message, { tone: "danger" });
      notify(said);
      if (then) then();
      else router.refresh();
    });
  const instead = form.general ? "People who pick “Something else” get Spector's short form instead." : "New clients won't see it, and a link you sent to it opens Spector's short form instead.";
  const kept = form.answers ? ` The ${form.answers === 1 ? "answer" : `${form.answers} answers`} you have ${form.answers === 1 ? "stays" : "stay"} on ${form.answers === 1 ? "its client's page" : "each client's page"}.` : "";
  return (
    <>
      <Menu>
        <MenuTrigger asChild>{children}</MenuTrigger>
        <MenuContent align="end">
          <MenuItem disabled={busy} onSelect={() => run(() => duplicateForm(form.id), "Copy made, as a draft")}>
            <Copy aria-hidden />
            Duplicate
          </MenuItem>
          {form.live ? (
            <MenuItem onSelect={() => setAsking("off")}>
              <Power aria-hidden />
              Turn off
            </MenuItem>
          ) : null}
          <MenuSeparator />
          <MenuItem destructive onSelect={() => setAsking("delete")}>
            <Trash2 aria-hidden />
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog
        open={asking !== null}
        onOpenChange={(open) => !open && !busy && setAsking(null)}
        title={asking === "delete" ? `Delete ${form.name}?` : `Turn off ${form.name}?`}
        description={asking === "delete" ? `${form.live ? `${instead} ` : ""}This can't be undone.${kept}` : `${instead} It stays here as a draft, and you can publish it again.`}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={busy}>Cancel</Button>
            </DialogClose>
            {asking === "delete" ? (
              <Button variant="destructive" loading={busy} onClick={() => run(() => removeForm(form.id), "Form deleted", onGone)}>
                Delete form
              </Button>
            ) : (
              <Button variant="primary" loading={busy} onClick={() => run(() => turnOff(form.id), "Form turned off")}>
                Turn off
              </Button>
            )}
          </>
        }
      />
    </>
  );
}
