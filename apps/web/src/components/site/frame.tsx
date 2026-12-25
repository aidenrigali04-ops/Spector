import { clsx } from "clsx";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";

/*
 * The frames the public site shows the product in, matched to the hero's playing workspace: white, 18px corners, a
 * hairline edge and one long soft shadow. Everything inside is drawn with the app's own tokens at the app's own sizes,
 * so the pictures are the product, not illustrations of it.
 */

export const FRAME = "overflow-hidden rounded-[18px] border border-[rgb(16_34_54/0.07)] bg-paper";
export const FRAME_SHADOW = "shadow-[0_1px_2px_rgb(16_34_54/0.04),0_12px_32px_-14px_rgb(28_52_110/0.16),0_30px_60px_-36px_rgb(40_80_170/0.2)]";

/** An app window: a slim bar with what's open, then the content. */
export function AppFrame({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={clsx(FRAME, FRAME_SHADOW, className)}>
      <div className="flex h-11 items-center justify-between gap-3 border-b border-line px-4 text-[13px]">
        <span className="truncate font-medium text-ink">{title}</span>
        {aside ? <span className="shrink-0 text-muted">{aside}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** A browser window: for public pages, where the address is part of the point. */
export function BrowserFrame({ path, children, className }: { path: string; children: ReactNode; className?: string }) {
  return (
    <div className={clsx(FRAME, FRAME_SHADOW, className)}>
      <div className="flex h-11 items-center gap-3 border-b border-line bg-desk/60 px-4">
        <span aria-hidden="true" className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-[rgb(14_20_34/0.12)]" />
          <span className="size-2.5 rounded-full bg-[rgb(14_20_34/0.12)]" />
          <span className="size-2.5 rounded-full bg-[rgb(14_20_34/0.12)]" />
        </span>
        <span className="mx-auto flex h-7 w-full max-w-[420px] items-center justify-center gap-1.5 rounded-md bg-paper px-3 text-[12.5px] text-muted ring-1 ring-line">
          <Lock className="size-3" aria-hidden="true" />
          <span className="truncate">{path}</span>
        </span>
        <span aria-hidden="true" className="w-[42px]" />
      </div>
      {children}
    </div>
  );
}

/** A small grey label inside a frame: a matter's name, a count. */
export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-surface px-2 text-[12px] font-medium text-ink-2", className)}>{children}</span>;
}

/** A frame's top bar: what's open on the left, anything else on the right. */
export function Bar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("flex h-12 min-w-0 items-center gap-2.5 border-b border-line px-4 text-[13.5px] font-medium text-ink", className)}>{children}</div>;
}

/** The large panel: a translucent white bezel around one white app surface. */
export function Bezel({ children, className, inner }: { children: ReactNode; className?: string; inner?: string }) {
  return (
    <div className={clsx("site-bezel min-w-0 rounded-[26px] p-2 sm:p-2.5", className)}>
      <div className={clsx("site-bezel-in min-w-0 overflow-hidden rounded-[18px] bg-paper", inner)}>{children}</div>
    </div>
  );
}

/** The soft blue square an icon sits in. */
export function IconTile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span aria-hidden="true" className={clsx("grid size-[30px] shrink-0 place-items-center rounded-[9px] bg-cta-soft text-cta [&_svg]:size-4", className)}>
      {children}
    </span>
  );
}

/** Initials on a tinted disc. */
const TINT = {
  blue: "bg-cta text-white",
  navy: "bg-[#1d3059] text-white",
  pale: "bg-[#dbe5ff] text-cta-ink",
  grey: "bg-[#e9edf4] text-ink-2",
} as const;
export function Face({ initials, tint = "pale", className }: { initials: string; tint?: keyof typeof TINT; className?: string }) {
  return (
    <span aria-hidden="true" className={clsx("grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold", TINT[tint], className)}>
      {initials}
    </span>
  );
}
