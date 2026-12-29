"use client";

import { useEffect, useState } from "react";
import type { ChatScope } from "./chat-scope";

/** What a question would be about: the chat it's asked in, or the client or matter a new chat is on. */
export type ChoiceAbout = { kind: "chat" | "client" | "matter"; id: string };

/** What a new chat on `scope` is about; null when nothing is chosen. */
export const aboutScope = (scope: ChatScope): ChoiceAbout | null =>
  scope.kind === "matter" ? { kind: "matter", id: scope.matter.id } : scope.kind === "client" ? { kind: "client", id: scope.client.id } : null;

/**
 * What the chat box says before anyone types when Spector can't answer there, since the client declined AI use; null
 * when it can, or while that isn't known. Only words: the server decides again on each question.
 */
export function useClientChoice(about: ChoiceAbout | null): string | null {
  const [said, setSaid] = useState<{ key: string; notice: string } | null>(null);
  const key = about ? `${about.kind}=${encodeURIComponent(about.id)}` : null;
  useEffect(() => {
    if (!key) return;
    const asked = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/chats/choice?${key}`, { signal: asked.signal });
        const body = res.ok ? ((await res.json()) as { notice?: unknown }) : null;
        if (!asked.signal.aborted) setSaid(typeof body?.notice === "string" ? { key, notice: body.notice } : null);
      } catch {
        // The question itself says it, when it's sent.
      }
    })();
    return () => asked.abort();
  }, [key]);
  return said && said.key === key ? said.notice : null;
}
