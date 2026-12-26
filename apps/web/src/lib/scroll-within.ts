/**
 * Scrolls `el` into view inside its nearest scrolling ancestor only. `Element.scrollIntoView` scrolls every
 * ancestor that can scroll, the shell's clipped frame included, which slid the whole screen up after a chat
 * answer. This moves one scroller and nothing else. With "start" it stops short by the element's scroll margin,
 * and both "start" and "nearest" by the scroller's own scroll padding, as the browser does.
 */
export function scrollWithin(
  el: HTMLElement | null | undefined,
  { block = "start", behavior = "auto" }: { block?: "start" | "center" | "nearest"; behavior?: ScrollBehavior } = {},
): void {
  if (!el || !el.isConnected) return;
  let box: HTMLElement | null = el.parentElement;
  let upward = false;
  while (box) {
    const { overflowY: y, display, flexDirection } = getComputedStyle(box);
    upward = display === "flex" && flexDirection === "column-reverse";
    if ((y === "auto" || y === "scroll") && box.scrollHeight > box.clientHeight) break;
    box = box.parentElement;
  }
  if (!box) return;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const offset = r.top - b.top + box.scrollTop;
  // Something lies over the scroller's top (the ruler in Docs).
  const covered = scrollPaddingTop(box);
  let top = offset - covered - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
  if (block === "center") top = offset - (box.clientHeight - r.height) / 2;
  if (block === "nearest") {
    if (r.top >= b.top + covered && r.bottom <= b.bottom) return;
    top = r.top < b.top + covered ? offset - covered : offset - box.clientHeight + r.height;
  }
  const max = box.scrollHeight - box.clientHeight;
  // A list laid out from its foot (column-reverse) counts from there: the bottom is 0, and up is negative.
  const [low, high] = upward ? [-max, 0] : [0, max];
  box.scrollTo?.({ top: Math.max(low, Math.min(top, high)), behavior });
}

/** How much of a scroller's top is covered, by its own scroll padding. */
export function scrollPaddingTop(scroller: HTMLElement): number {
  return parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
}
