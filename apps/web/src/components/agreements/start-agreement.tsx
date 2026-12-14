"use client";

import { useContext, useRef, useState, type ReactNode } from "react";
import { templatesForNewAgreement } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementTemplate } from "@/server/agreements/queries";
import type { PickedClient } from "../docs/client-combobox";
import { ShellContext } from "../shell/shell-context";
import { NewAgreementDialog } from "./new-agreement-dialog";

/**
 * Starts a new agreement from somewhere other than the Agreements page: a chat's `/send-for-signature`.
 * The templates are read the first time it's asked for, not with every chat; the dialog opens filed under the
 * chat's client and on its matter, when the member can read them, and the member can change either.
 */
export function useAgreementStarter({
  client,
  matter,
}: {
  client: PickedClient | null;
  /** The chat's matter: filed on it only with its client known. */
  matter: string | null;
}): { start: () => void; dialog: ReactNode } {
  // Read without requiring it, as the chat's other pieces do: a chat is shown in the shell, its tests without.
  const shell = useContext(ShellContext);
  const [templates, setTemplates] = useState<AgreementTemplate[] | null>(null);
  const [open, setOpen] = useState(false);
  const loading = useRef(false);

  const start = () => {
    if (templates) {
      setOpen(true);
      return;
    }
    // A second press while the templates load opens nothing twice.
    if (loading.current) return;
    loading.current = true;
    void templatesForNewAgreement()
      .catch(() => null)
      .then((got) => {
        loading.current = false;
        if (!got) {
          shell?.notify("Couldn't load the templates. Try again.", { tone: "danger" });
          return;
        }
        setTemplates(got);
        setOpen(true);
      });
  };

  const dialog = templates ? (
    <NewAgreementDialog
      open={open}
      onOpenChange={setOpen}
      templates={templates}
      initialTemplate={null}
      initialClient={client}
      initialMatter={client ? matter : null}
    />
  ) : null;
  return { start, dialog };
}
