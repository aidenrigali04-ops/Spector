"use client";

import type { MessageFile } from "@spector/core/messages";
import { useCallback, useRef, useState } from "react";
import { discardUploads, startUploads } from "@/server/messages/actions";

export interface Attachment extends MessageFile {
  key: string;
  /** 0 to 1; 1 is ready to send. */
  progress: number;
}

const MAX_FILES = 10;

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

/** The composer's files: each uploads as soon as it's added, and is sent once all are in. */
export function useAttachments(channelId: string) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  /** The files still attached, each with what stops its upload. */
  const attached = useRef(new Map<string, AbortController>());
  const change = useCallback((key: string, patch: Partial<Attachment>) => setFiles((l) => l.map((f) => (f.key === key ? { ...f, ...patch } : f))), []);
  const drop = (keys: string[]) => {
    for (const k of keys) attached.current.delete(k);
    setFiles((l) => l.filter((f) => !keys.includes(f.key)));
  };

  const add = async (list: File[]) => {
    if (!list.length) return;
    setProblem(null);
    if (attached.current.size + list.length > MAX_FILES) return setProblem("A message can have up to ten files.");
    if (list.some((f) => f.size === 0)) return setProblem("That file is empty.");
    // On the message at once, so it isn't sent without them while a large picture is measured.
    const next = list.map((f): Attachment => ({ key: crypto.randomUUID(), id: "", name: f.name || "file", mime: f.type || "application/octet-stream", size: f.size, width: null, height: null, progress: 0 }));
    for (const f of next) attached.current.set(f.key, new AbortController());
    setFiles((l) => [...l, ...next]);
    const sizes = await Promise.all(list.map(pictureSize));
    const r = await startUploads(channelId, next.map(({ name, mime, size }, i) => ({ name, mime, size, ...sizes[i]! }))).catch(() => null);
    if (!r?.ok) {
      drop(next.map((f) => f.key));
      return setProblem(r?.error ?? "You're offline. The file wasn't attached.");
    }
    await Promise.all(
      next.map(async (f, i) => {
        const slot = r.data[i]!;
        const stop = attached.current.get(f.key)?.signal;
        // Taken off while it was starting.
        if (!stop) return giveBack(slot.id);
        change(f.key, { id: slot.id, ...sizes[i]! });
        try {
          await put(slot.uploadUrl, list[i]!, slot.mime, stop, (progress) => change(f.key, { progress }));
          change(f.key, { progress: 1 });
        } catch {
          giveBack(slot.id);
          if (stop.aborted) return;
          drop([f.key]);
          setProblem(`${f.name} didn't upload. Try again.`);
        }
      }),
    );
  };
  const remove = ({ key, id, progress }: Attachment) => {
    const upload = attached.current.get(key);
    drop([key]);
    // One still uploading is given back when it stops.
    if (progress < 1) upload?.abort();
    else giveBack(id);
  };
  const clear = () => {
    attached.current.clear();
    setFiles([]);
    setProblem(null);
  };
  return { files, problem, add, remove, clear, uploading: files.some((f) => f.progress < 1) };
}
