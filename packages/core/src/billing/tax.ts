/*
 * Sales tax (M5, Slice 5d). A rate is held in millionths, so 7.625% is 76,250: Hawaii passes on 4.712%, and New Mexico's
 * places each have a rate of their own. Spector never says what is taxable: the firm does. Browser-safe.
 */

/** The largest rate a firm can enter: 30%. */
export const MAX_TAX_PPM = 300_000;

/** A percentage as typed, "7.625" or "7.625%", in millionths. Null for nothing, a fifth decimal, or more than 30%. */
export function parseTaxRate(input: string): number | null {
  const m = /^(\d{1,2})?(?:\.(\d{1,4}))?\s*%?$/.exec(input.trim());
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const ppm = Number(m[1] ?? 0) * 10_000 + Number((m[2] ?? "").padEnd(4, "0"));
  return ppm >= 1 && ppm <= MAX_TAX_PPM ? ppm : null;
}

/** A rate as it's read: "7.625%", "8%". */
export function formatTaxRate(ppm: number): string {
  const rest = (ppm % 10_000).toString().padStart(4, "0").replace(/0+$/, "");
  return `${Math.floor(ppm / 10_000)}${rest ? `.${rest}` : ""}%`;
}

/** What the client reads beside the tax: "New Mexico gross receipts tax (7.625%)". */
export const taxLabel = (name: string | null, ppm: number | null): string => (name && ppm ? `${name} (${formatTaxRate(ppm)})` : "Tax");
