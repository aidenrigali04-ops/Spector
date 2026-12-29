"use client";

import { createContext, useContext } from "react";
import type { NavFeatures } from "./nav";
import type { Toast, Undo } from "./toasts";

/** The kinds of record the shell's preview opens: a document or a colleague (a firm member) from a Docs chip, a meeting from its link in Messages. */
export type RefKind = "client" | "person" | "matter" | "document" | "member" | "meeting";

/** A record named somewhere (a row, a chip, a record's quick action). */
export interface ContextRef {
  kind: RefKind;
  id: string;
  label: string;
  /** A matter's client, where it is known: a chat started from the matter is checked against it (D1). */
  clientId?: string;
}

/** The shell's one preview tab: the record a row or chip opened. (Checks and chats have their own panel, AppFrame's.) */
export type PreviewTab = "record";

export interface PreviewState {
  open: boolean;
  tab: PreviewTab;
  /** The record a row or chip opened (a client, person or matter). */
  record?: ContextRef;
  /** Changes on every request, so opening the same record again reads it again. */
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
  preview: PreviewState;
  openRecord: (ref: ContextRef) => void;
  /** Close the record, and the panel with it. */
  dismissRecord: () => void;
  closePreview: () => void;
  togglePreview: () => void;
  /** True when the preview has anything to show, so its toggle never opens an empty panel. */
  previewAvailable: boolean;

  /**
   * What a new chat starts with: its text, and the record it is about (a matter's becomes the chat's matter, a
   * client's its client). Changing `key` resets the home screen.
   */
  seed: Seed;
  startChat: (text?: string, refs?: ContextRef[]) => void;
  /** Home has used the seed with this key: it is emptied, so a later visit to Home starts fresh. */
  clearSeed: (key: number) => void;

  /** A toast. With `undo`, it offers Undo (and Z) for 5 seconds, then says `undo.done` once undone. */
  notify: (text: string, options?: NotifyOptions) => void;

  openPalette: () => void;
  /** Keyboard shortcuts (?): what the keys do. */
  openShortcuts: () => void;

  /** Ends the session of the person signed in and returns to sign-in. Asks first when something they wrote in Messages would go with it. */
  signOut: (me: string) => void;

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
