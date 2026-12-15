/** A small card that follows the pointer while something is dragged onto the page, instead of a picture of its button. */
export function dragGhost(e: React.DragEvent, text: string) {
  const card = document.createElement("div");
  card.textContent = text;
  card.className = "fixed -top-40 left-0 max-w-[280px] truncate rounded-md border border-cta-line bg-paper px-3 py-1.5 text-sm font-medium text-ink shadow-modal";
  document.body.appendChild(card);
  e.dataTransfer.setDragImage(card, 12, 14);
  // The browser takes its picture as the drag starts.
  setTimeout(() => card.remove(), 0);
}
