"use client";

import { useMemo } from "react";
import type { ContextRef } from "@/lib/sample-data";
import { CreateClientButton } from "../crm/create-client-dialog";
import { ShellContext, useShell } from "../shell/shell-context";
import type { PickedClient } from "./client-combobox";

/**
 * Clients' own Create client (its sheet, its conflict check), for a firm with no client yet: every
 * document is filed under one. Made, the new client is handed to Docs to file the document under,
 * rather than opened beside the page as Clients does. Needs a CreateClientProvider above it.
 */
export function CreateFirstClient({ onCreated }: { onCreated: (client: PickedClient) => void }) {
  const shell = useShell();
  const value = useMemo(
    () => ({
      ...shell,
      // Create client opens the client it made; here the person carries on with the document.
      openRecord: (ref: ContextRef) =>
        ref.kind === "client" ? onCreated({ id: ref.id, name: ref.label }) : shell.openRecord(ref),
    }),
    [shell, onCreated],
  );
  return (
    <ShellContext value={value}>
      <CreateClientButton />
    </ShellContext>
  );
}
