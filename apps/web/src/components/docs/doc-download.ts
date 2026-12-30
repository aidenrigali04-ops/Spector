/*
 * File > Download (Slice 7): the document as a Word file or a PDF, made on the server from its last save
 * (GET /api/docs/[id]/download). What's typed here saves first, so the file holds it; if it can't save, the download
 * waits rather than leave the latest changes out. The file comes back as a blob, so a refusal is said here instead
 * of the browser opening an error page, and so is what the file couldn't hold (a letter a PDF's fonts don't have).
 */

import { LEFT_OUT_HEADER, leftOutWords } from "@spector/core/docs";

export type DownloadFormat = "docx" | "pdf";

type Notify = (text: string, options?: { tone?: "danger" | "info" }) => void;

/** The name the server gave the file (its UTF-8 name, else its plain one). */
function nameFrom(disposition: string | null, fallback: string): string {
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "");
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1]!);
    } catch {
      // A name that isn't valid UTF-8: the plain one.
    }
  }
  return /filename="([^"]+)"/i.exec(disposition ?? "")?.[1] ?? fallback;
}

export async function downloadDocument(
  id: string,
  format: DownloadFormat,
  { flush, saved, notify }: { flush: () => Promise<unknown>; saved: () => boolean; notify: Notify },
): Promise<void> {
  await flush();
  if (!saved()) {
    notify("Your latest changes haven't saved, so they'd be left out of the download. Try again once they save.", {
      tone: "danger",
    });
    return;
  }
  if (format === "pdf") notify("Making the PDF…", { tone: "info" });
  let blob: Blob;
  let name: string;
  let leftOut: string | null;
  try {
    const response = await fetch(`/api/docs/${id}/download?format=${format}`);
    if (!response.ok) throw new Error(`download ${response.status}`);
    blob = await response.blob();
    name = nameFrom(response.headers.get("content-disposition"), `Document.${format}`);
    leftOut = leftOutWords(response.headers.get(LEFT_OUT_HEADER), format);
  } catch {
    notify("Couldn't download the document. Try again.", { tone: "danger" });
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has the file once the click is handled; the URL can go a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (leftOut) notify(leftOut, { tone: "danger" });
}
