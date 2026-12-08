import { clsx } from "clsx";
import type { PreviewLine } from "@/server/docs/queries";

/**
 * The top of a document's first page, small, as Google Docs' thumbnails show it: its heading and first
 * lines in the page's serif, drawn at half size so a few words still read. Decoration: the title next
 * to it says what it is.
 */
export function PageThumb({ lines, className }: { lines: PreviewLine[]; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx("block h-full w-full overflow-hidden bg-paper px-3 pt-3", className)}
    >
      <span className="block w-[200%] origin-top-left scale-50 font-serif text-[11px] leading-[15px] text-ink-2">
        {lines.map((line, i) =>
          line.heading ? (
            <span
              key={i}
              className="mb-1.5 block text-[15px] leading-[19px] font-semibold text-ink"
            >
              {line.text}
            </span>
          ) : (
            <span key={i} className="mb-1.5 block">
              {line.text}
            </span>
          ),
        )}
      </span>
    </span>
  );
}
