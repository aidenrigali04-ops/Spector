import { ChevronDown, ChevronUp } from "lucide-react";

/**
 * The top edge of a page's side panel where there's no room beside the page: the panel sits under it as a sheet,
 * its tabs always showing, and this opens it or puts it away.
 */
export function SheetHandle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const Icon = open ? ChevronDown : ChevronUp;
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={open ? "Hide the panel" : "Show the panel"}
      onClick={onToggle}
      className="sticky top-0 z-10 flex h-5 w-full shrink-0 items-center justify-center bg-paper text-icon hover:text-ink lg:hidden"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
