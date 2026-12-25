"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import type { SmartServices } from "@/components/composer/smart/services";
import { composerNamesOf, conflictsFor, daysOf, documentOf } from "./office";
import { tryHref } from "./paths";
import { current, useDemo } from "./store";

/** What the question box asks a firm, answered by the sample one. A member's box asks the server (`useSmartServices`). */
export function useOffice(): SmartServices {
  const router = useRouter();
  const { clients, matters, docs } = useDemo();
  return useMemo(() => {
    // The sample has no zone of its own: its days are the visitor's.
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    return {
      names: composerNamesOf({ clients, matters, docs }, timeZone),
      settled: true,
      // Every name is in `names` already.
      search: async () => [],
      document: async (id) => documentOf(current(), id),
      day: async (date, members) => daysOf(current(), date, members, timeZone),
      conflicts: async (name) => conflictsFor(current(), name),
      open: (href) => router.push(tryHref(href)),
    };
  }, [clients, matters, docs, router]);
}
