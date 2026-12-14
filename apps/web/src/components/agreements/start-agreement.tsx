"use client";

import { useContext, useRef, useState, type ReactNode } from "react";
import { templatesForNewAgreement } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementTemplate } from "@/server/agreements/queries";
import type { PickedClient } from "../docs/client-combobox";
import { ShellContext } from "../shell/shell-context";
import { NewAgreementDialog } from "./new-agreement-dialog";
import { readRecordAgreements } from "./record-agreements";

/**
 * Starts a new agreement from somewhere other than the Agreements page: a chat's `/send-for-signature`.
 * The templates are read the first time it's asked for, not with every chat; the dialog opens at once, holding their
 * places until they come (and closes, saying so, if they can't be read). It's filed under the chat's client and on
 * its matter, when the member can read them, and the member can change either. A chat just
 * started from Home knows its matter but not yet its client: the matter's client is looked up with the templates.
 */
export function useAgreementStarter({
  client,
  matter,
}: {
  /** The chat's client, when the page knows it. */
  client: PickedClient | null;
  /** The chat's matter (fixed for the chat): filed on it only with its client known. */
  matter: string | null;
}): { start: () => void; dialog: ReactNode } {
  // Read without requiring it, as the chat's other pieces do: a chat is shown in the shell, its tests without.
  const shell = useContext(ShellContext);
  const [templates, setTemplates] = useState<AgreementTemplate[] | null>(null);
  // The matter's client, looked up when the page didn't say it.
  const [found, setFound] = useState<PickedClient | null>(null);
  const [open, setOpen] = useState(false);
  const loading = useRef(false);
  const filedUnder = client ?? found;

  const start = () => {
    setOpen(true);
    // A second press while the templates load reads them only once.
    if (templates || loading.current) return;
    loading.current = true;
    void Promise.all([
      templatesForNewAgreement().catch(() => null),
      // Not found (or not the member's to see): the dialog asks for the client, as on the Agreements page.
      !client && matter ? readRecordAgreements("matter", matter).then((r) => r.client, () => null) : null,
    ]).then(([got, matterClient]) => {
      loading.current = false;
      if (!got) {
        setOpen(false);
        shell?.notify("Couldn't load the templates. Try again.", { tone: "danger" });
        return;
      }
      setFound(matterClient);
      setTemplates(got);
    });
  };

  const dialog = (
    <NewAgreementDialog
      open={open}
      onOpenChange={setOpen}
      templates={templates}
      initialTemplate={null}
      initialClient={filedUnder}
      initialMatter={filedUnder ? matter : null}
    />
  );
  return { start, dialog };
}
