"use client";

import { useRef, type ReactNode } from "react";

/** Pressing a paper ticks its line, the same as the checkbox beside its name. */
export function FolderHands({ children }: { children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={room}
      className="file-room"
      onClick={(e) => {
        const paper = (e.target as Element).closest<HTMLElement>("[data-paper]");
        if (paper) room.current?.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[Number(paper.dataset.paper)]?.click();
      }}
    >
      <div className="file">{children}</div>
    </div>
  );
}

/** Prints the page's one sheet: what to bring and what to ask (PrintSheet). */
export function PrintButton({ className, children }: { className: string; children: ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.print()}>
      {children}
    </button>
  );
}
