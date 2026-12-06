/**
 * The class that turns on the 2026 design tokens (globals.css). Wrap new surfaces in it. Overlay
 * components add it to their portalled content, which renders outside any wrapper. Task U6 moves
 * the tokens to :root, after which this class is harmless.
 */
export const UI_SCOPE = "spector-ui";

/** Visible keyboard focus for every focusable base component: a 2px --ring outline, 2px out. */
export const FOCUS_RING =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";
