/**
 * Scrolls `el` into view inside its nearest scrolling ancestor only. `Element.scrollIntoView` scrolls every
 * ancestor that can scroll, the shell's clipped frame included, which slid the whole screen up after a chat
 * answer. This moves one scroller and nothing else. With "start" it stops short by the element's scroll margin.
 */
export function scrollWithin(
  el: HTMLElement | null | undefined,
  { block = "start", behavior = "auto" }: { block?: "start" | "center" | "nearest"; behavior?: ScrollBehavior } = {},
): void {
  if (!el || !el.isConnected) return;
  let box: HTMLElement | null = el.parentElement;
  while (box) {
    const y = getComputedStyle(box).overflowY;
    if ((y === "auto" || y === "scroll") && box.scrollHeight > box.clientHeight) break;
    box = box.parentElement;
  }
  if (!box) return;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const offset = r.top - b.top + box.scrollTop;
  let top = offset - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
  if (block === "center") top = offset - (box.clientHeight - r.height) / 2;
  if (block === "nearest") {
    if (r.top >= b.top && r.bottom <= b.bottom) return;
    top = r.top < b.top ? offset : offset - box.clientHeight + r.height;
  }
  const max = box.scrollHeight - box.clientHeight;
  box.scrollTo?.({ top: Math.max(0, Math.min(top, max)), behavior });
}
