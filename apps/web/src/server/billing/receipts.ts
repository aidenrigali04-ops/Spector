import "server-only";
import { privateFiles } from "./private-files";

/* Expense receipts (M5, Slice 2a), in the private "receipts" bucket. */

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/heic": "heic", "image/webp": "webp" };
export const RECEIPT_TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", heic: "image/heic", webp: "image/webp" };

/** Where a new receipt for an expense goes: a fresh name each upload, so a replaced receipt never overwrites. */
export function receiptPath(firmId: string, expenseId: string, _name: string, type: string): string {
  return `${firmId}/${expenseId}/${Date.now()}.${EXT[type] ?? "pdf"}`;
}

export const { store: storeReceipt, remove: removeReceipt, read: readReceipt } = privateFiles("receipts", Object.values(EXT));
