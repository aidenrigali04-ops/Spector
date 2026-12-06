import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the theme names globals.css adds, so `rounded-full` replaces `rounded-control`
// and `tracking-tight` replaces `tracking-headline` instead of both staying in the class list.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["control", "composer", "menu", "menu-item"],
      shadow: ["float", "halo"],
      tracking: ["headline"],
      text: ["display", "title", "body", "small", "caption"],
    },
  },
});

/** Join class names; when two utilities set the same property, the later one (the caller's) wins. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
