"use server";

import { answerRequest, askInPortal, keepRequestOpen, requestLink, stopAsking, type Ask, type AskResult } from "@/server/portal/asks";
import type { PortalChange } from "@/server/portal/people";

/*
 * What a client is asked for in the portal, from the matter that waits for it. The database checks that whoever asks can
 * open the matter, and that a link is a lawyer's to make. A link comes back to pass on; nothing is sent.
 */

const text = (value: unknown): string => (typeof value === "string" ? value : "");

export async function askClient(ask: Ask): Promise<AskResult> {
  return askInPortal({
    matterId: text(ask?.matterId),
    partId: ask?.partId == null ? null : text(ask.partId),
    accessId: text(ask?.accessId),
    wants: ask?.wants === "answer" ? "answer" : "file",
    what: text(ask?.what),
    example: text(ask?.example),
    from: text(ask?.from),
    to: text(ask?.to),
    until: text(ask?.until),
  });
}

export async function askedLink(requestId: string): Promise<AskResult> {
  return requestLink(text(requestId));
}

/** To the end of a day. One that ran out opens again. */
export async function keepOpen(requestId: string, day: string): Promise<PortalChange> {
  return keepRequestOpen(text(requestId), text(day));
}

export async function answerClient(requestId: string, words: string): Promise<PortalChange> {
  return answerRequest(text(requestId), text(words));
}

export async function stopAskingClient(requestId: string): Promise<PortalChange> {
  return stopAsking(text(requestId));
}
