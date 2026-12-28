"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { openDirect } from "@/server/messages/people-actions";
import { offline } from "./use-messages";

/** Opens your conversation with someone, or your own notes. */
export function useWriteTo(me: string) {
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const write = async (id: string) => {
    setOpening(id);
    const r = await openDirect(id === me ? [] : [id]).catch(offline("The conversation wasn't opened."));
    setOpening(null);
    setProblem(r.ok ? null : r.error);
    if (!r.ok) return;
    router.push(`/messages/${r.data}`);
    // Lists it in the sidebar: a layout isn't drawn again by going to a page.
    router.refresh();
  };
  return { opening, problem, write };
}
