"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import type { Result } from "@/server/messages/write";

/** What a panel or a dialog reads once it's open, by an id. */
export function useLoad<T>(load: (id: string) => Promise<Result<T>>, id: string) {
  const [state, setState] = useState<Result<T> | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void load(id)
      .catch((): Result<T> => ({ ok: false, error: "You're offline." }))
      .then((r) => live && setState(r));
    return () => {
      live = false;
    };
  }, [load, id, tries]);
  return { state, again: () => setTries((n) => n + 1) };
}

/** Until it's here: that it's on its way, or why it didn't come. */
export function Wait({ state, again }: { state: Result<unknown> | null; again: () => void }) {
  if (!state) return <p className="px-5 py-6 text-sm text-muted">Loading…</p>;
  return state.ok ? null : (
    <p role="alert" className="flex items-center gap-2 px-5 py-6 text-sm text-danger">
      {state.error}
      <Button variant="link" size="sm" onClick={again}>
        Try again
      </Button>
    </p>
  );
}
