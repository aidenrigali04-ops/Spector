import type { Looked, StartUpload } from "@/server/portal/requests";

/*
 * One file on its way out of a client's browser: a place for it is asked for, its bytes go straight to storage, and the
 * server looks at what arrived. Each step can be tried again: the same file gets the same place.
 */

/** The most one file can be, as the database has it. */
export const UPLOAD_MAX_BYTES = 100 * 1024 * 1024;

export const TROUBLE = {
  kind: "Only photos and PDFs can be added.",
  photo: "That photo can't be opened here. Save it as a JPEG or a PDF, then add it.",
  size: "That file is over 100 MB. Split it into smaller ones, or ask the firm how to send it.",
  copy: "You've added this one already.",
  many: "That's more than 20 files. Put several pages in one PDF, or remove some.",
  unreadable: "That file doesn't open. If it needs a password, save a copy without one, then add it again.",
  gone: "This isn't open any more, so it wasn't added. Reload the page to see where it stands.",
  unavailable: "Files can't be added right now. Try again later, or contact the firm.",
  offline: "It didn't get through. Check your connection and try again.",
  kept: "It wasn't removed. Check your connection and try again.",
  stays: "It can't be removed any more. Reload the page to see where it stands.",
} as const;
export type Trouble = keyof typeof TROUBLE;
/** Trying the same again can help. */
export const worthTrying = (t: Trouble): boolean => t === "offline" || t === "unavailable";

async function answer<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

/** The bytes, straight to storage; how far along is told on the way. False when they didn't all get there. */
function put(url: string, file: Blob, onPart: (part: number) => void, stop: AbortSignal): Promise<boolean> {
  return new Promise((done) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("content-type", "application/pdf");
    request.setRequestHeader("x-upsert", "true");
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) onPart(e.loaded / e.total);
    };
    // Refused as there already: an earlier try got there, and only its answer didn't get back.
    request.onload = () => done((request.status >= 200 && request.status < 300) || request.status === 409 || (request.status === 400 && /exists/i.test(request.responseText)));
    request.onerror = () => done(false);
    request.onabort = () => done(false);
    stop.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
}

export interface Way {
  address: string;
  requestId: string;
  /** Its place, as soon as it has one. False when another file here has it: they're the same. */
  onPlace: (id: string) => boolean;
  /** How much of it is there, from 0 to 1. */
  onPart: (part: number) => void;
  /** All of it is: it's being looked at. */
  onThere: () => void;
  stop: AbortSignal;
}
export type Sent = ({ id: string } & Looked) | { trouble: Trouble };

export async function sendUpload(name: string, file: Blob, way: Way): Promise<Sent> {
  if (file.size > UPLOAD_MAX_BYTES) return { trouble: "size" };
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const base = `/portal/${way.address}`;
    const place = await answer<StartUpload>(`${base}/requests/${way.requestId}/files`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, sha256, bytes: file.size }),
    });
    if (!place.ok) return { trouble: place.why };
    if (!way.onPlace(place.id)) return { trouble: "copy" };
    if ("looked" in place) return { id: place.id, ...place.looked };
    if (way.stop.aborted || !(await put(place.uploadUrl, file, way.onPart, way.stop))) return { trouble: "offline" };
    way.onThere();
    const looked = await answer<({ ok: true } & Looked) | { ok: false; why: "gone" | "unreadable" }>(`${base}/files/${place.id}`, { method: "POST" });
    return looked.ok ? { id: place.id, pages: looked.pages, checks: looked.checks } : { trouble: looked.why };
  } catch (err) {
    if (!way.stop.aborted) console.error("[spector] A file didn't upload", err);
    return { trouble: "offline" };
  }
}

/** Takes one out: `stays` when it can't come out any more, as it was sent from another tab or they're signed out. */
export async function takeOut(address: string, id: string): Promise<"out" | "stays" | "offline"> {
  try {
    return (await answer<{ ok: boolean }>(`/portal/${address}/files/${id}`, { method: "DELETE" })).ok ? "out" : "stays";
  } catch (err) {
    console.error("[spector] A file wasn't removed", err);
    return "offline";
  }
}
