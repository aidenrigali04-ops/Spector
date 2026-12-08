"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { DocSaves, SaveStatus } from "./doc-saves";

export type { SaveStatus } from "./doc-saves";

/** A page read from the server shows its text as saved: nothing's been typed there. */
const savedOnServer = (): SaveStatus => "saved";

/**
 * A document's saves, as the editor on screen shows them (see doc-saves.ts): where its text stands,
 * kept current. While the editor is on screen the saves are its own; when it goes (another page of
 * the app, hidden for Back, or gone) they save on the way out and carry on without it, and a failure
 * from then on shows wherever the person is.
 */
export function useAutosave(saves: DocSaves): SaveStatus {
  const status = useSyncExternalStore(saves.subscribe, saves.getStatus, savedOnServer);
  useEffect(() => saves.attach(), [saves]);
  return status;
}
