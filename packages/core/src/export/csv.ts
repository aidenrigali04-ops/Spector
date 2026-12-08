/*
 * CSV as RFC 4180 writes it: a comma between fields, a CRLF after each row, and a field quoted when
 * it holds a comma, a quote or a line break, or a semicolon or a tab: Excel in much of Europe splits
 * fields at a semicolon, and a field split there could start a formula. A field a spreadsheet would read as a formula (one that
 * starts with =, +, -, @, a tab or a carriage return) starts with an apostrophe instead, as OWASP
 * advises, so opening an export never runs what someone typed into a record.
 */

/** What a spreadsheet takes for the start of a formula, full-width forms included. */
const FORMULA = /^[=+\-@\t\r＝＋－＠]/;
const QUOTE = /[",;\t\r\n]/;

/** One field, defused and quoted as it needs. */
export function csvField(value: string): string {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return QUOTE.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The rows as CSV text, the first being the header. Every row ends with CRLF. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => `${row.map(csvField).join(",")}\r\n`).join("");
}
