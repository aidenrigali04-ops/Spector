/** Visible keyboard focus for every focusable base component: a 2px --ring outline, 2px out. */
export const FOCUS_RING =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-cta";

/** A quiet neutral fill on hover, in 120ms (globals.css `hover-fill`), for buttons, chips and rows. */
export const HOVER_FILL = "hover-fill";

/** Press feedback: scales to 0.98 while pressed, off under reduced motion. */
export const PRESS = "motion-safe:active:scale-[0.98]";

/** The rail's current page: a soft pill (globals.css `nav-pill-active`). For the nav. */
export const NAV_PILL_ACTIVE = "nav-pill-active";
