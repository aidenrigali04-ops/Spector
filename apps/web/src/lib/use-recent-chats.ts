"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { RecentChat } from "@/components/shell/rail-recent";

/** `GET /api/chats?limit=N`: the member's latest chats, or null when the answer isn't a list. */
export async function fetchChats(
  limit: number,
  signal?: AbortSignal,
  { archived = false }: { archived?: boolean } = {},
): Promise<RecentChat[] | null> {
  const res = await fetch(`/api/chats?limit=${limit}${archived ? "&archived=1" : ""}`, { signal, cache: "no-store" });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { chats?: unknown } | null;
  if (!body || !Array.isArray(body.chats)) return null;
  return body.chats.filter(
    (c): c is RecentChat =>
      typeof c === "object" &&
      c !== null &&
      typeof (c as RecentChat).id === "string" &&
      typeof (c as RecentChat).updatedAt === "string",
  );
}

/**
 * The member's latest chats for Recent (C4), fetched again when the page changes or `refresh` does. Nothing
 * is fetched while chat is off. A failed load keeps the list it had: Recent's checks still show.
 */
export function useRecentChats(
  limit: number,
  { enabled, refresh, archived = false }: { enabled: boolean; refresh?: string; archived?: boolean },
): RecentChat[] {
  const pathname = usePathname();
  const [chats, setChats] = useState<RecentChat[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchChats(limit, controller.signal, { archived })
      .then((list) => {
        if (list) setChats(list);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled, limit, pathname, refresh, archived]);
  return enabled ? chats : [];
}
