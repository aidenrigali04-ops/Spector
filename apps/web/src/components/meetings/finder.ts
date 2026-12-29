"use client";

import { useEffect, useState } from "react";
import type { FoundMeeting } from "@/server/meetings/search";
import { useShell } from "../shell/shell-context";
import { useViewerOrNull } from "../viewer";

/** How long typing pauses before meetings are asked for, as ⌘K's other searches do. */
const PAUSE_MS = 150;

/** ⌘K's meetings for what's typed: by their titles, then by their notes. None for a visitor, and none while it's asking. */
export function useFoundMeetings(query: string): FoundMeeting[] {
  const { nav } = useShell();
  const on = useViewerOrNull() !== null && nav?.foundation === true;
  const q = query.trim();
  const [found, setFound] = useState<{ q: string; meetings: FoundMeeting[] } | null>(null);
  useEffect(() => {
    if (!on || !/[\p{L}\p{N}]/u.test(q)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/meetings/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q }), signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ meetings: FoundMeeting[] }>) : null))
        .then((body) => body && setFound({ q, meetings: body.meetings }))
        .catch(() => {});
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [on, q]);
  return on && found?.q === q ? found.meetings : NONE;
}
const NONE: FoundMeeting[] = [];
