import { photoPage } from "./photo-pdf";

/*
 * An expense's receipt on its way to the server (M5, Slice 2a). A hosted function takes a request of 4.5 MB at most, and
 * a phone's photo is often more, so a big one is made smaller here first.
 */

export const RECEIPT_ACCEPT = "application/pdf,image/png,image/jpeg,image/heic,image/webp";
export const RECEIPT_BYTES = 4_000_000;
export const RECEIPT_RULE = "A receipt is a PDF up to 4 MB, or a photo (PNG, JPEG, HEIC or WebP).";

/** Why a file can't be a receipt as it is, or null. */
export function receiptProblem(file: { type: string; size: number }): string | null {
  return RECEIPT_ACCEPT.split(",").includes(file.type) && file.size > 0 && file.size <= RECEIPT_BYTES ? null : RECEIPT_RULE;
}

/** The file to send: as it is when it fits, and a photo that doesn't as a smaller JPEG. */
export async function receiptToSend(file: File): Promise<{ file: File } | { problem: string }> {
  const smaller = file.size > RECEIPT_BYTES && file.type.startsWith("image/");
  const page = smaller ? await photoPage(file) : null;
  if (smaller && !page) return { problem: "Your browser can't make that photo smaller. Attach a JPEG or a PDF up to 4 MB." };
  const ready = page ? new File([page.jpeg], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" }) : file;
  const problem = receiptProblem(ready);
  return problem ? { problem } : { file: ready };
}
