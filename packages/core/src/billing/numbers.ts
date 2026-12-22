/** An invoice's number: the firm's prefix, the year, and the year's sequence, "HO-2026-0001". It keeps counting past 9999. */
export function invoiceNumber(prefix: string, year: number, sequence: number): string {
  return `${prefix}-${year}-${String(sequence).padStart(4, "0")}`;
}

/** A number prefix a firm may set: 1 to 6 capital letters or digits. */
export function isNumberPrefix(text: string): boolean {
  return /^[A-Z0-9]{1,6}$/.test(text);
}
