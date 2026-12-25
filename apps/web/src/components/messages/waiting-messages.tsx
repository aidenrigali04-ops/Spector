"use client";

import { useEffect } from "react";
import { useViewerOrNull } from "@/components/viewer";
import { namesKept, UNSENT } from "./kept";

/**
 * Sends what was written in Messages without a connection, on whichever page of Spector its author opens next. Part of
 * the app's frame, so the outbox itself only loads when something waits in it.
 */
export function WaitingMessages() {
  const me = useViewerOrNull()?.id;
  useEffect(() => {
    if (me && namesKept(me, UNSENT).length)
      void import("./outbox")
        .then(({ outboxOf }) => outboxOf(me).start())
        .catch(() => undefined);
  }, [me]);
  return null;
}
