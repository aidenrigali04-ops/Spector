"use client";

import { fold } from "@spector/core";
import { useContext, useRef, useState, type ReactNode } from "react";
import { templatesForNewAgreement } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementAbout } from "../composer/composer-parts";
import type { AgreementTemplate } from "@/server/agreements/queries";
import type { PickedClient } from "../docs/client-combobox";
import { ShellContext } from "../shell/shell-context";
import { NewAgreementDialog } from "./new-agreement-dialog";
import { readRecordAgreements } from "./record-agreements";

/** What people call a template by another name than its own. */
const ALSO_CALLED: readonly (readonly [name: RegExp, said: RegExp])[] = [
  [/^engagement letter$/, /\b(?:engagement agreement|retainer)\b/],
  [/\bnda\b/, /\b(?:nda|non-?disclosure|confidentiality agreement)\b/],
];

/** The one template the words ask for: "an engagement letter", "an NDA". The firm's own before Spector's; null when several would do. */
export function templateAsked(words: string, templates: readonly AgreementTemplate[]): AgreementTemplate | null {
  const said = fold(words);
  const named = templates.filter((t) => said.includes(fold(t.name)));
  // "Flat fee agreement" was said, not "Fee agreement".
  const longest = Math.max(...named.map((t) => t.name.length));
  const asked = named.length > 0 ? named.filter((t) => t.name.length === longest) : templates.filter((t) => ALSO_CALLED.some(([name, called]) => name.test(fold(t.name)) && called.test(said)));
  const own = asked.filter((t) => t.source === "firm");
  return own.length === 1 ? own[0]! : asked.length === 1 ? asked[0]! : null;
}

/**
 * Starts a new agreement from somewhere other than the Agreements page: a chat's `/send-for-signature`.
 * The templates are read the first time it's asked for, not with every chat; the dialog opens at once, holding their
 * places until they come (and closes, saying so, if they can't be read). It's filed under the chat's client and on
 * its matter, when the member can read them, and the member can change either. A chat just
 * started from Home knows its matter but not yet its client: the matter's client is looked up with the templates.
 * `start` can name another client and matter, whoever a sentence is about, and the words that say which template: the
 * dialog then waits for the templates (the promise says when it's done), and opens on that one.
 */
export function useAgreementStarter({
  client,
  matter,
}: {
  /** The chat's client, when the page knows it. */
  client: PickedClient | null;
  /** The chat's matter (fixed for the chat): filed on it only with its client known. */
  matter: string | null;
}): { start: (about?: AgreementAbout) => Promise<void>; dialog: ReactNode } {
  // Read without requiring it, as the chat's other pieces do: a chat is shown in the shell, its tests without.
  const shell = useContext(ShellContext);
  const [templates, setTemplates] = useState<AgreementTemplate[] | null>(null);
  // The matter's client, looked up when the page didn't say it.
  const [found, setFound] = useState<PickedClient | null>(null);
  const [open, setOpen] = useState(false);
  const loading = useRef<Promise<void> | null>(null);
  /** Closed while the templates were on their way: they come for the next one, and open nothing. */
  const shut = useRef(false);
  /** Who this one is for, when it was started for someone. */
  const [about, setAbout] = useState<AgreementAbout | null>(null);
  const named = about?.client ? about : null;
  const filedUnder = named?.client ?? client ?? found;

  const start = async (next?: AgreementAbout) => {
    setAbout(next ?? null);
    shut.current = false;
    if (templates || !next) setOpen(true);
    // A second press while the templates load reads them only once.
    if (templates || loading.current) return loading.current ?? undefined;
    loading.current = Promise.all([
      templatesForNewAgreement().catch(() => null),
      // Not found (or not the member's to see): the dialog asks for the client, as on the Agreements page.
      !client && matter ? readRecordAgreements("matter", matter).then((r) => r.client, () => null) : null,
    ]).then(([got, matterClient]) => {
      loading.current = null;
      if (!got) {
        setOpen(false);
        // Nobody is waiting for them any more.
        if (shut.current) return;
        shell?.notify("Couldn't load the templates. Try again.", { tone: "danger" });
        return;
      }
      setFound(matterClient);
      setTemplates(got);
      if (!shut.current) setOpen(true);
    });
    return loading.current;
  };

  const dialog = (
    <NewAgreementDialog
      open={open}
      onOpenChange={(on) => {
        shut.current = !on;
        setOpen(on);
      }}
      templates={templates}
      initialTemplate={about && templates ? templateAsked(about.asks, templates) : null}
      initialClient={filedUnder}
      initialMatter={named ? named.matter : filedUnder ? matter : null}
      initialSigner={named?.person ?? null}
    />
  );
  return { start, dialog };
}
