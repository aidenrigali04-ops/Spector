"use client";

import type { RecipientRole } from "@spector/core/agreements";
import { TabletSmartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { InPersonSitting } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Button, Dialog } from "../ui";

/*
 * Sign in person, as PandaDoc's in-person signing: a client at the office signs on this device. The lawyer starts
 * it for the one whose turn it is; the page that opens is the signing page they'd get by link, saying who is
 * hosting, and it asks for the device back when they're done.
 */

/**
 * Whether someone can sign in person now: a lawyer's agreement out for signature, their turn, and someone outside
 * the firm (a colleague signs from their own account; a CC has nothing to sign).
 */
export function canSignInPerson(
  agreement: { canSend: boolean; status: string },
  r: { in_app: boolean; turn: boolean; role: RecipientRole },
): boolean {
  return agreement.canSend && (agreement.status === "sent" || agreement.status === "viewed") && r.turn && !r.in_app && r.role !== "cc";
}

export function SignInPerson({
  agreementId,
  recipient: r,
  size = "xs",
}: {
  agreementId: string;
  recipient: { id: string; name: string };
  size?: "xs" | "sm";
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const begin = () =>
    start(async () => {
      const res = await agreementAction("start_in_person_signing", { agreement_id: agreementId, recipient_id: r.id });
      if (!res.ok) {
        setOpen(false);
        notify(res.message);
        router.refresh();
        return;
      }
      router.push((res.data as InPersonSitting).path);
    });

  return (
    <>
      <Button variant="secondary" size={size} onClick={() => setOpen(true)}>
        <TabletSmartphone aria-hidden />
        Sign in person
      </Button>
      {open ? (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) setOpen(false);
          }}
          title={`Sign in person with ${r.name}`}
          description={`For when ${r.name} is with you: they sign on this device.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} onClick={begin} autoFocus>
                Open for {r.name}
              </Button>
            </>
          }
        >
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink-2">
            <li>Hand them this device. They read the agreement and sign it here, as they would from the link.</li>
            <li>Nothing is sent to them, and the link they were sent keeps working.</li>
            <li>It stays open for two hours. The history and the certificate show it was signed in person, with you hosting.</li>
          </ul>
        </Dialog>
      ) : null}
    </>
  );
}
