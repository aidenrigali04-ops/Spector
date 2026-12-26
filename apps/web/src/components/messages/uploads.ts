"use client";

import type { MessageFile } from "@spector/core/messages";
import { useEffect, useSyncExternalStore } from "react";
import { discardUploads, startUploads } from "@/server/messages/actions";

/*
 * The files on what's being written in each conversation and thread, for this page's life. They're held here, as what's
 * typed is (drafts.ts), so a thread that's closed and opened again still has them, and one goes on uploading meanwhile.
 */

export interface Attachment extends MessageFile {
  key: string;
  /** 0 to 1; 1 is ready to send. */
  progress: number;
  /** Stops its upload. */
  stop: AbortController;
}

interface Attached {
  files: Attachment[];
  problem: string | null;
}

const MAX_FILES = 10;
const NOTHING: Attached = { files: [], problem: null };
const held = new Map<string, Attached>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const attachedTo = (key: string): Attached => held.get(key) ?? NOTHING;
const hold = (key: string, to: Partial<Attached>) => {
  held.set(key, { ...attachedTo(key), ...to });
  for (const fn of listeners) fn();
};

/** Whether files wait here to be sent. */
export const hasFiles = (key: string): boolean => attachedTo(key).files.length > 0;

async function pictureSize(file: File): Promise<{ width: number | null; height: number | null }> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return { width: null, height: null };
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { width: null, height: null };
  }
}

function put(url: string, file: File, mime: string, stop: AbortSignal, onProgress: (p: number) => void): Promise<void> {
  // XMLHttpRequest, because fetch can't report how much of an upload has gone.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(0.99, e.loaded / e.total));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
    xhr.onerror = () => reject(new Error("network"));
    xhr.onabort = () => reject(new Error("stopped"));
    stop.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

/** Files that won't be sent after all are removed from storage. One the server doesn't hear about goes within a week. */
const giveBack = (fileId: string) => void discardUploads([fileId]).catch(() => undefined);

const change = (key: string, file: Attachment, to: Partial<Attachment>) => hold(key, { files: attachedTo(key).files.map((f) => (f.key === file.key ? { ...f, ...to } : f)) });
const drop = (key: string, gone: Attachment[]) => hold(key, { files: attachedTo(key).files.filter((f) => !gone.some((g) => g.key === f.key)) });

async function attach(channelId: string, key: string, list: File[]) {
  if (!list.length) return;
  if (attachedTo(key).files.length + list.length > MAX_FILES) return hold(key, { problem: "A message can have up to ten files." });
  if (list.some((f) => f.size === 0)) return hold(key, { problem: "That file is empty." });
  // On the message at once, so it isn't sent without them while a large picture is measured.
  const next = list.map(
    (f): Attachment => ({ key: crypto.randomUUID(), id: "", name: f.name || "file", mime: f.type || "application/octet-stream", size: f.size, width: null, height: null, progress: 0, stop: new AbortController() }),
  );
  hold(key, { files: [...attachedTo(key).files, ...next], problem: null });
  const sizes = await Promise.all(list.map(pictureSize));
  const r = await startUploads(channelId, next.map(({ name, mime, size }, i) => ({ name, mime, size, ...sizes[i]! }))).catch(() => null);
  if (!r?.ok) {
    drop(key, next);
    return hold(key, { problem: r?.error ?? "You're offline. The file wasn't attached." });
  }
  await Promise.all(
    next.map(async (f, i) => {
      const slot = r.data[i]!;
      const { signal } = f.stop;
      // Taken off while it was starting.
      if (signal.aborted) return giveBack(slot.id);
      change(key, f, { id: slot.id, ...sizes[i]! });
      try {
        await put(slot.uploadUrl, list[i]!, slot.mime, signal, (progress) => change(key, f, { progress }));
        change(key, f, { progress: 1 });
      } catch {
        giveBack(slot.id);
        if (signal.aborted) return;
        drop(key, [f]);
        hold(key, { problem: `${f.name} didn't upload. Try again.` });
      }
    }),
  );
}

function detach(key: string, f: Attachment) {
  drop(key, [f]);
  // One still uploading is given back when it stops.
  if (f.progress < 1) f.stop.abort();
  else giveBack(f.id);
}

/** The composer's files: each uploads as soon as it's added, and is sent once all are in. `key` is the thread's first message, or the conversation. */
export function useAttachments(channelId: string, key: string) {
  const { files, problem } = useSyncExternalStore(
    subscribe,
    () => attachedTo(key),
    () => NOTHING,
  );
  // What went wrong has been read by the time its composer closes. What goes wrong after that is there when it opens.
  useEffect(() => () => void (attachedTo(key).problem && hold(key, { problem: null })), [key]);
  return {
    files,
    problem,
    add: (list: File[]) => attach(channelId, key, list),
    remove: (f: Attachment) => detach(key, f),
    clear: () => hold(key, NOTHING),
    uploading: files.some((f) => f.progress < 1),
  };
}
