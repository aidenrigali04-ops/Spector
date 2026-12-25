"use client";

import type { MessageFile } from "@spector/core/messages";
import { useCallback, useRef, useState } from "react";
import { startUploads } from "@/server/messages/actions";

export interface Attachment extends MessageFile {
  key: string;
  /** 0 to 1; 1 is ready to send. */
  progress: number;
  error?: string;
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

function put(url: string, file: File, onProgress: (p: number) => void): Promise<void> {
  // XMLHttpRequest, because fetch can't report how much of an upload has gone.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(0.99, e.loaded / e.total));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(file);
  });
}

/** The composer's files: each uploads as soon as it's added, and is sent once all are in. */
export function useAttachments(channelId: string) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const held = useRef(0);
  const change = useCallback((key: string, patch: Partial<Attachment>) => setFiles((l) => l.map((f) => (f.key === key ? { ...f, ...patch } : f))), []);

  const add = async (list: File[]) => {
    if (!list.length) return;
    setProblem(null);
    if (held.current + list.length > MAX_FILES) return setProblem("A message can have up to ten files.");
    if (list.some((f) => f.size === 0)) return setProblem("That file is empty.");
    held.current += list.length;
    const fail = (message: string, keys: string[]) => {
      held.current -= keys.length;
      setFiles((l) => l.filter((f) => !keys.includes(f.key)));
      setProblem(message);
    };
    const sizes = await Promise.all(list.map(pictureSize));
    const next = list.map((f, i): Attachment => ({ key: crypto.randomUUID(), id: "", name: f.name || "file", mime: f.type || "application/octet-stream", size: f.size, ...sizes[i]!, progress: 0 }));
    setFiles((l) => [...l, ...next]);
    const r = await startUploads(channelId, next.map(({ name, mime, size, width, height }) => ({ name, mime, size, width, height }))).catch(() => null);
    if (!r?.ok) return fail(r?.error ?? "You're offline. The file wasn't attached.", next.map((f) => f.key));
    await Promise.all(
      next.map(async (f, i) => {
        const slot = r.data[i]!;
        change(f.key, { id: slot.id });
        try {
          await put(slot.uploadUrl, list[i]!, (progress) => change(f.key, { progress }));
          change(f.key, { progress: 1 });
        } catch {
          fail(`${f.name} didn't upload. Try again.`, [f.key]);
        }
      }),
    );
  };
  const remove = (key: string) => {
    held.current = Math.max(0, held.current - 1);
    setFiles((l) => l.filter((f) => f.key !== key));
  };
  const clear = () => {
    held.current = 0;
    setFiles([]);
    setProblem(null);
  };
  return { files, problem, add, remove, clear, uploading: files.some((f) => f.progress < 1) };
}
