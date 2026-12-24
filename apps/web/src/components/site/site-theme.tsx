"use client";

import { useEffect } from "react";

/**
 * Keeps dialogs and menus light too: they open in a portal on <body>, outside the site's `theme-light` wrapper, so
 * the class goes on <body> while a site page is open and comes off when the visitor moves into the app.
 */
export function SiteTheme() {
  useEffect(() => {
    document.body.classList.add("theme-light");
    return () => document.body.classList.remove("theme-light");
  }, []);
  return null;
}
