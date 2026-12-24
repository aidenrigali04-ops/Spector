import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";

/*
 * The site's section titles below the hero: a small white pill that names the part of Spector, a large title in two
 * tones (the claim in ink, the rest of the sentence in grey), and the paragraph set at the far right on the title's
 * last line. The look comes from the owner's reference (2026-12-22); site.css holds the ground, cards and shadows.
 */
export const H2 = "text-balance text-[36px] leading-[1.05] font-medium tracking-[-0.042em] [word-spacing:0.05em] text-ink md:text-[52px] md:leading-[1.04]";

/** The paragraph beside or under a title. */
export const LEDE = "text-pretty text-[16px] leading-[1.65] text-ink-2";

/** The quiet half of a two-tone title. Large text only: it's 3.4:1 on the ground. */
export const Soft = ({ children }: { children: ReactNode }) => <span className="text-[#7b879a]">{children}</span>;

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx("site-label w-fit rounded-full bg-paper px-[11px] py-[5px] text-[12.5px] leading-4 font-medium text-ink", className)}>{children}</p>;
}

export function SectionHead({
  id,
  label,
  title,
  children,
  more,
  center = false,
  className,
}: {
  id: string;
  label: string;
  title: ReactNode;
  children?: ReactNode;
  /** The page that tells the rest. */
  more?: { href: string; label: string };
  center?: boolean;
  className?: string;
}) {
  if (center) {
    return (
      <div className={clsx("flex flex-col items-center text-center", className)}>
        <Label>{label}</Label>
        <h2 id={id} className={clsx(H2, "mt-5")}>
          {title}
        </h2>
        {children ? <div className={clsx(LEDE, "mt-5 max-w-[46ch] text-balance")}>{children}</div> : null}
      </div>
    );
  }
  return (
    <div className={clsx("flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-12", className)}>
      <div>
        <Label>{label}</Label>
        <h2 id={id} className={clsx(H2, "mt-5 max-w-[17ch]")}>
          {title}
        </h2>
      </div>
      {children ? (
        <div className={clsx(LEDE, "max-w-[46ch] lg:w-[400px] lg:shrink-0 lg:pb-1")}>
          {children}
          {more ? (
            <p className="mt-3">
              <Link href={more.href} className="text-[15px] font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
                {more.label}
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The page's column: the same width as the header. */
export function Shell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("mx-auto max-w-[1240px] px-5 md:px-8", className)}>{children}</div>;
}

/** A section's vertical rhythm, the same everywhere so the page reads as one piece. */
export const SECTION_Y = "py-16 md:py-[68px]";

/** The small print under a sample: what's fictional. */
export function SampleNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx("mt-4 text-[13px] text-muted", className)}>{children}</p>;
}
