"use client";

import { useEffect, useState } from "react";
import type { PortalPeople } from "@/server/portal/people";

/*
 * Who has the portal, as a client's record and the sheet for a new update read it: each asks for itself, so nothing
 * else on the page waits for it. A change is told to every place that shows it, since a record shows its cards twice.
 */

/** Reads in flight: one however many places ask at once, let go once it's answered. */
const reads = new Map<string, Promise<PortalPeople>>();
const changes = new EventTarget();

const keyOf = (clientId: string, matterId: string | null) => (matterId ? `${clientId}?matter=${matterId}` : clientId);

export function readPortalPeople(clientId: string, matterId: string | null = null): Promise<PortalPeople> {
  const key = keyOf(clientId, matterId);
  const held = reads.get(key);
  if (held) return held;
  const list = fetch(`/api/portal/clients/${key}`).then((res) => (res.ok ? (res.json() as Promise<PortalPeople>) : Promise.reject(new Error(String(res.status)))));
  const done = () => {
    if (reads.get(key) === list) reads.delete(key);
  };
  list.then(done, done);
  reads.set(key, list);
  return list;
}

/** Someone was given the portal, or it was turned off: read it again wherever it shows. */
export function portalPeopleChanged(clientId: string): void {
  for (const key of [...reads.keys()]) if (key.startsWith(clientId)) reads.delete(key);
  changes.dispatchEvent(new Event(clientId));
}

/** Null while it's first read; what was there stays while it's read again. */
export function usePortalPeople(clientId: string, matterId: string | null = null): PortalPeople | "failed" | null {
  const key = keyOf(clientId, matterId);
  const [state, setState] = useState<{ key: string; result: PortalPeople | "failed" } | null>(null);
  useEffect(() => {
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      readPortalPeople(clientId, matterId).then(
        (result) => {
          if (mine === asked) setState({ key, result });
        },
        (err: unknown) => {
          if (mine !== asked) return;
          console.error("[spector] Could not read who has the client portal", err);
          setState({ key, result: "failed" });
        },
      );
    };
    read();
    changes.addEventListener(clientId, read);
    return () => {
      asked = -1;
      changes.removeEventListener(clientId, read);
    };
  }, [clientId, matterId, key]);
  return state?.key === key ? state.result : null;
}
