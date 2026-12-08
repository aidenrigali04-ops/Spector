"use client";

import { createContext, useContext } from "react";
import type { Chat, ContextRef } from "@/lib/sample-data";
import type { NavFeatures } from "./nav";
import type { Toast, Undo } from "./toasts";

export type PreviewTab = "document" | "sources" | "steps" | "record" | "send";

export interface PreviewState {
  open: boolean;
  tab: PreviewTab;
  /** The source to scroll to and mark, when a [n] chip opened the panel. */
  source?: number;
  /** The clause to scroll to and mark, when a flag opened the panel. */
  clause?: string;
  /** The record a chip opened (a client, matter or file). */
  record?: ContextRef;
  /** Changes on every request, so asking for the same passage twice still scrolls and flashes. */
  nonce: number;
}

export interface NotifyOptions {
  tone?: Toast["tone"];
  undo?: Undo;
}

export interface Seed {
  text: string;
  refs: ContextRef[];
  key: number;
}

export interface ShellApi {
  /** The chat on screen, if any. Its document, sources and steps fill the preview. */
  chat?: Chat;
  setChat: (chat: Chat | undefined) => void;

  preview: PreviewState;
  openPreview: (tab: PreviewTab, at?: { source?: number; clause?: string }) => void;
  openRecord: (ref: ContextRef) => void;
  /** Close a record or the send step, and go back to the chat's own tabs (or close the panel). */
  dismissTab: (tab: "record" | "send") => void;
  closePreview: () => void;
  togglePreview: () => void;
  /** True when the preview has anything to show, so its toggle never opens an empty panel. */
  previewAvailable: boolean;

  /** What a new chat starts with. Changing `key` resets the home screen. */
  seed: Seed;
  startChat: (text?: string, refs?: ContextRef[]) => void;

  /** A toast. With `undo`, it offers Undo (and Z) for 5 seconds, then says `undo.done` once undone. */
  notify: (text: string, options?: NotifyOptions) => void;

  /** Client context: passages a lawyer chose to save, used in every chat about that client. */
  clientContext: Record<string, string[]>;
  saveToClient: (clientId: string, text: string) => void;
  forgetFromClient: (clientId: string, index: number) => void;

  /** Chats whose document went out for signature in this session. */
  sent: ReadonlySet<string>;
  markSent: (chatId: string) => void;

  openPalette: () => void;

  /** Ends the session and returns to sign-in. */
  signOut: () => void;

  /** What the server allows here: chat, checks, history and accounts (`navFeatures(env)`). */
  nav: ShellNav;
  /** Changes when a run starts or settles, so the rail's Recent is fetched again. */
  recentKey: string;
  refreshRecent: (key: string) => void;
}

/** `navFeatures(env)`, plus whether a visitor's checks are kept here (a local store) and whether sign-up is offered. */
export interface ShellNav extends NavFeatures {
  visitorHistory?: boolean;
  signUp?: boolean;
}

export const ShellContext = createContext<ShellApi | null>(null);

export function useShell(): ShellApi {
  const api = useContext(ShellContext);
  if (!api) throw new Error("useShell must be used inside <Shell>");
  return api;
}
