// Plain module (no "use client"): the server layout inlines NAV_FOLD_BOOT_SCRIPT, the sidebar reads the same
// rule through parseFolded. Browser-safe; nothing here reads storage except through the script.

/** localStorage: the folded sidebar sections, comma-separated ("firm,recent"); "none" when every one is open. */
export const FOLD_KEY = "spector:nav-folded";

/** The sections that fold. */
export const FOLD_SECTIONS = ["tools", "firm", "recent"] as const;

/** Unset, empty or malformed: Firm starts folded (none of its screens works yet), the rest open. */
export const FOLD_DEFAULT = "firm";

/** The attribute on `<html>` the boot script sets: the folded ids, space-separated, or "none". */
export const FOLD_ATTR = "data-nav-folded";

/**
 * A stored value as the folded sections. "none" is none; a list of known ids is those; anything else
 * (nothing stored, empty, an unknown id, a stray comma) is the default.
 */
export function parseFolded(raw: string | null): Set<string> {
  if (raw === "none") return new Set();
  const ids = raw ? raw.split(",") : [];
  const known = ids.length > 0 && ids.every((id) => (FOLD_SECTIONS as readonly string[]).includes(id));
  return new Set(known ? ids : [FOLD_DEFAULT]);
}

/**
 * The stored fold state, put on `<html>` before the first paint, so the sidebar's CSS (globals.css) draws
 * each section folded or open from the first frame; React takes over when it hydrates. Inlined in the root
 * layout's head; the same rule as `parseFolded`, written out because the script holds no interpolated data.
 */
export const NAV_FOLD_BOOT_SCRIPT = `var h=document.documentElement;h.setAttribute("data-nav-folded","firm");try{var v=localStorage.getItem("spector:nav-folded");if(v==="none")h.setAttribute("data-nav-folded","none");else if(v){var p=v.split(",");if(p.every(function(x){return x==="tools"||x==="firm"||x==="recent"}))h.setAttribute("data-nav-folded",p.join(" "))}}catch(e){}`;
