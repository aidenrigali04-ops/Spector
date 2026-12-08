import type { Platform } from "@spector/core/docs";

/**
 * Whether keys are written with ⌘ (a Mac, an iPad) or Ctrl, read from the browser as ProseMirror
 * reads it (navigator.platform first), so the table's keys and Tiptap's own "Mod" always agree.
 */
export function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const name = nav.platform || nav.userAgentData?.platform || nav.userAgent;
  return /mac|iphone|ipad|ipod/i.test(name) ? "mac" : "other";
}
