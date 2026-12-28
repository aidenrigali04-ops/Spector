"use client";

import { createContext, useContext, useMemo, useRef, useState } from "react";

/** What can be asked for from anywhere in Messages: a button in the rail, a page, a menu, a command. */
export type Asked = { what: "message" | "preferences" | "pause" | "status" } | { what: "channel"; name?: string } | { what: "details"; id: string };

interface AskApi {
  /** What's open. The sidebar draws it, which is on every page of Messages; the rail draws your status, and a conversation its details. */
  asked: Asked | null;
  /** Opens it. `from` has the keyboard again once it's closed: a menu's own button, or the field a command was typed in. */
  ask: (what: Asked, from?: HTMLElement | null) => void;
  close: () => void;
  /** For its dialog, as that closes. */
  back: (e: Event) => void;
}

const AskContext = createContext<AskApi>({ asked: null, ask: () => {}, close: () => {}, back: () => {} });

export const useAsk = () => useContext(AskContext);

export function AskProvider({ children }: { children: React.ReactNode }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const from = useRef<HTMLElement | null>(null);
  const api = useMemo<AskApi>(
    () => ({
      asked,
      ask: (what, opener = null) => {
        from.current = opener;
        setAsked(what);
      },
      close: () => setAsked(null),
      back: (e) => {
        if (!from.current?.isConnected) return;
        e.preventDefault();
        from.current.focus({ preventScroll: true });
      },
    }),
    [asked],
  );
  return <AskContext.Provider value={api}>{children}</AskContext.Provider>;
}
