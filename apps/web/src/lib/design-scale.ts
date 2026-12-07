/**
 * The spacing and type scales for new surfaces (tokens in globals.css), with when to use each step.
 * The design page renders these; new UI uses only these steps and sizes.
 */

export const SPACE_SCALE = [
  { px: 4, step: "1", use: "Hairline nudges: an icon against its text, a chip's inner gap." },
  { px: 8, step: "2", use: "Inside a group: a label and its control, a chip and the text it describes, controls in a row." },
  { px: 12, step: "3", use: "Padding inside compact surfaces: the composer bar, menu rows (horizontal)." },
  { px: 16, step: "4", use: "Between groups on one surface; card padding; the chat column's side padding on phones." },
  { px: 24, step: "6", use: "Between surfaces (composer to suggestions, card to card); the chat column's side padding on desktop." },
  { px: 32, step: "8", use: "Between major blocks: the first-run greeting to the composer." },
  { px: 48, step: "12", use: "Around a page's first block on a phone." },
  { px: 64, step: "16", use: "Around a page's first block on a wide screen." },
] as const;

export const TYPE_SCALE = [
  { name: "Display", className: "text-display", px: 32, use: "The first-run greeting only, in the display serif, weight 500." },
  { name: "Title", className: "text-title", px: 18, use: "Section and dialog titles, weight 500." },
  { name: "Body", className: "text-body", px: 16, use: "Content and the composer's input." },
  { name: "Small", className: "text-small", px: 14, use: "Secondary: menu rows, chips, controls, hints. Muted when it describes." },
  { name: "Caption", className: "text-caption", px: 12, use: "Status lines and descriptions under a menu row. Always muted." },
] as const;
