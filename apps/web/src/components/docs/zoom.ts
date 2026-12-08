"use client";

import { parseZoom, type Zoom } from "@spector/core/docs";
import { useCallback } from "react";
import { usePersonSetting } from "./person-setting";

/*
 * The page's zoom, remembered for the person in this browser (Google Docs keeps it per person, not
 * per document), under `spector:docs:zoom:<personId>`; another tab follows a change made here.
 */

/** The person's zoom and a way to change it. The server draws 100%; the remembered zoom follows once the page is live. */
export function useZoom(personId: string): [Zoom, (zoom: Zoom) => void] {
  const [stored, store] = usePersonSetting("zoom", personId);
  const set = useCallback((zoom: Zoom) => store(String(zoom)), [store]);
  return [parseZoom(stored), set];
}
