import { scrollPaddingTop } from "@/lib/scroll-within";

/** Where what the desk shows begins on the screen: under the ruler, which lies over its top (doc-page.tsx). */
export const deskTop = (desk: HTMLElement): number =>
  desk.getBoundingClientRect().top + scrollPaddingTop(desk);
