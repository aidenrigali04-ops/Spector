import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the theme names globals.css adds, so `rounded-full` replaces `rounded-composer`
// and `text-xs` replaces `text-2xs` instead of both staying in the class list.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["composer"],
      shadow: ["raise", "float", "modal", "button", "button-primary", "focus", "halo"],
      tracking: ["headline"],
      text: ["2xs", "md", "doc"],
    },
  },
});

/** Join class names; when two utilities set the same property, the later one (the caller's) wins. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
