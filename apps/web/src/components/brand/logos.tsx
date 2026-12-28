import { cn } from "@/lib/cn";
import { clsx } from "clsx";
import { useId } from "react";

/*
 * The Spector logo family.
 *
 * Every product has its own logo, treated as a mark rather than an icon (the way a suite of
 * office apps gives each app a logo). The family rules:
 *  - One 24px grid. Shapes sit on whole and half pixels so they stay crisp at 16, 20 and 24px.
 *  - One palette: five blues from deep to pale, plus white. No outlines; depth comes from tone.
 *  - One silhouette per product, readable at 16px without the label: a card, a folder, a page
 *    with a fold, a sealed page, a receipt, a calendar, a voice, a speech bubble, a shield,
 *    linked nodes, a grid, stacked pages, an envelope.
 *  - Sharp like the rest of the system: big shapes round at 1.5 to 2 units, text lines are pills.
 */
const DEEP = "#1a3fd1";
const BASE = "#2457f5";
const MID = "#5b83ff";
const LIGHT = "#a8c0ff";
const PALE = "#dbe5ff";
const WHITE = "#ffffff";

export type Product =
  | "clients"
  | "matters"
  | "docs"
  | "agreements"
  | "invoices"
  | "calendar"
  | "meetings"
  | "messages"
  | "mail"
  | "verify"
  | "agents"
  | "tables"
  | "templates";

/** Each product's name as people say it, for labels and accessible names. */
export const PRODUCT_NAMES: Record<Product, string> = {
  clients: "Clients",
  matters: "Matters",
  docs: "Docs",
  agreements: "Agreements",
  invoices: "Invoices",
  calendar: "Calendar",
  meetings: "Meetings",
  messages: "Messages",
  mail: "Mail",
  verify: "Verify",
  agents: "Agents",
  tables: "Review tables",
  templates: "Templates",
};

interface LogoProps {
  /** Rendered size in px. The art is drawn for 16 to 64. */
  size?: number;
  className?: string;
  /** Give a name when the logo stands alone; leave it out when a visible label sits beside it. */
  title?: string;
}

function Frame({ size = 20, className, title, children }: LogoProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={clsx("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {children}
    </svg>
  );
}

/**
 * Spector's own mark: the hexagon logo alone, in the brand blue, with nothing behind it. It is drawn
 * from the logo's shape (`.spector-mark` in globals.css) and filled with the text colour, so a caller on
 * a dark surface passes `text-white` and print passes `text-ink`. The blue tile version
 * (public/brand/spector-logo-badge.png) stays for the browser-tab and home-screen icons only.
 */
export function SpectorMark({ size = 24, className, title }: LogoProps) {
  return (
    <span
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      data-spector-mark=""
      className={cn("spector-mark inline-block shrink-0 text-cta", className)}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * The mark while Spector works (an answer streaming, its citations being checked, a document being read): it
 * turns, calm and steady (`spector-working` in globals.css; with reduced motion it breathes instead). It is
 * decorative: the status text beside it says what is happening. `moving={false}` holds it still and quiet
 * (reconnecting). The same box as the loader it replaced, so nothing moves when it comes or goes.
 */
export function WorkingMark({
  size = 16,
  moving = true,
  className,
}: {
  size?: number;
  moving?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-working-mark={moving ? "moving" : "still"}
      className={clsx(
        "inline-flex shrink-0",
        moving ? "spector-working" : "opacity-50",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <SpectorMark size={size} />
    </span>
  );
}

/** The mark with the name set beside it, for the rail, sign-in and emails. */
export function SpectorWordmark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-2", className)}>
      <SpectorMark size={size} />
      <span className="text-[15px] leading-none font-semibold tracking-[-0.02em] text-ink">Spector</span>
    </span>
  );
}

/** `day` is the Calendar logo's date; null leaves the page blank (the date isn't known yet). */
export function ProductLogo({ product, day = 7, ...props }: LogoProps & { product: Product; day?: number | null }) {
  const Art = ART[product];
  return (
    <Frame {...props}>
      <Art day={day} />
    </Frame>
  );
}

const ART: Record<Product, (p: { day: number | null }) => React.ReactNode> = {
  clients: () => (
    <>
      <rect x="2" y="4.5" width="20" height="15" rx="2" fill={BASE} />
      <path d="M4 4.5h7.5v15H4a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z" fill={DEEP} />
      <circle cx="6.75" cy="10" r="2.25" fill={WHITE} />
      <path d="M3.6 17.2a3.15 3.15 0 0 1 6.3 0Z" fill={WHITE} />
      <rect x="13.5" y="9" width="6" height="1.6" rx="0.8" fill={LIGHT} />
      <rect x="13.5" y="12.2" width="4" height="1.6" rx="0.8" fill={LIGHT} />
    </>
  ),
  matters: () => (
    <>
      <path
        d="M2 6a1.5 1.5 0 0 1 1.5-1.5h5.38c.4 0 .78.16 1.06.44L11.5 6.5h9A1.5 1.5 0 0 1 22 8v10.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5Z"
        fill={DEEP}
      />
      <rect x="5" y="7.5" width="11.5" height="7" rx="1" fill={WHITE} />
      <path d="M2 11.5h20v7a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5Z" fill={BASE} />
    </>
  ),
  docs: () => (
    <>
      <path
        d="M5.5 2h8.38c.4 0 .78.16 1.06.44l4.62 4.62c.28.28.44.66.44 1.06V20.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5v-17A1.5 1.5 0 0 1 5.5 2Z"
        fill={BASE}
      />
      <path d="M14 2l6 6h-4.5A1.5 1.5 0 0 1 14 6.5Z" fill={LIGHT} />
      <rect x="7" y="11" width="10" height="1.6" rx="0.8" fill={WHITE} />
      <rect x="7" y="14.2" width="10" height="1.6" rx="0.8" fill={WHITE} />
      <rect x="7" y="17.4" width="6.5" height="1.6" rx="0.8" fill={WHITE} />
    </>
  ),
  agreements: () => (
    <>
      <rect x="3" y="2" width="14" height="19" rx="1.5" fill={MID} />
      <rect x="5.5" y="5.5" width="9" height="1.6" rx="0.8" fill={WHITE} />
      <rect x="5.5" y="8.7" width="6" height="1.6" rx="0.8" fill={WHITE} />
      <path
        d="M5.6 15.4c1-1.9 2-2.1 2.4-.6.3 1.1.9 1.3 1.8.2"
        fill="none"
        stroke={WHITE}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14.2 18.6l-1 4.2 1.8-.8 1.2 1.4.4-3.8Z" fill={BASE} />
      <path d="M19.8 18.6l1 4.2-1.8-.8-1.2 1.4-.4-3.8Z" fill={BASE} />
      <circle cx="17" cy="15.5" r="4.75" fill={WHITE} />
      <circle cx="17" cy="15.5" r="4" fill={DEEP} />
      <circle cx="17" cy="15.5" r="2.2" fill="none" stroke={WHITE} strokeWidth="1.2" />
    </>
  ),
  invoices: () => (
    <>
      <path
        d="M5 3.5A1.5 1.5 0 0 1 6.5 2h11A1.5 1.5 0 0 1 19 3.5V22l-2.33-1.4L14.33 22 12 20.6 9.67 22l-2.34-1.4L5 22Z"
        fill={BASE}
      />
      <path d="M5 3.5A1.5 1.5 0 0 1 6.5 2h11A1.5 1.5 0 0 1 19 3.5V7H5Z" fill={DEEP} />
      <rect x="7.5" y="10" width="9" height="1.6" rx="0.8" fill={WHITE} />
      <rect x="7.5" y="13.2" width="5" height="1.6" rx="0.8" fill={WHITE} />
      <rect x="13" y="16.4" width="3.5" height="1.6" rx="0.8" fill={LIGHT} />
    </>
  ),
  calendar: ({ day }) => (
    <>
      <rect x="3" y="4" width="18" height="17.5" rx="2" fill={PALE} />
      <path d="M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3H3Z" fill={BASE} />
      <rect x="7" y="2" width="2" height="4.5" rx="1" fill={DEEP} />
      <rect x="15" y="2" width="2" height="4.5" rx="1" fill={DEEP} />
      <text
        x="12"
        y="18.5"
        textAnchor="middle"
        fontSize={(day ?? 0) > 9 ? 8.5 : 9.5}
        fontWeight="700"
        letterSpacing="-0.3"
        fill={DEEP}
        style={{ fontFamily: "var(--font-instrument), ui-sans-serif, system-ui, sans-serif" }}
      >
        {day}
      </text>
    </>
  ),
  meetings: () => (
    <>
      <rect x="2.5" y="9" width="2.6" height="6" rx="1.3" fill={LIGHT} />
      <rect x="6.6" y="5.5" width="2.6" height="13" rx="1.3" fill={MID} />
      <rect x="10.7" y="2.5" width="2.6" height="19" rx="1.3" fill={BASE} />
      <rect x="14.8" y="6.5" width="2.6" height="11" rx="1.3" fill={DEEP} />
      <rect x="18.9" y="9.5" width="2.6" height="5" rx="1.3" fill={MID} />
    </>
  ),
  messages: () => (
    <>
      <path
        d="M4 3h16a2 2 0 0 1 2 2v10.5a2 2 0 0 1-2 2h-9.5l-4.9 3.8c-.5.4-1.1 0-1.1-.6v-3.2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"
        fill={BASE}
      />
      <path d="M4.5 17.5h6l-4.9 3.8c-.5.4-1.1 0-1.1-.6Z" fill={DEEP} />
      <path
        d="M9.9 6.4l-1.1 8M15.2 6.4l-1.1 8M7.3 8.9h10.2M6.8 11.9h10.2"
        stroke={WHITE}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </>
  ),
  mail: () => (
    <>
      <rect x="2" y="4.5" width="20" height="15" rx="2" fill={BASE} />
      <path d="M2.4 6.6 12 13.4l9.6-6.8" fill="none" stroke={WHITE} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M2.6 18.8 9.4 12M21.4 18.8 14.6 12" fill="none" stroke={LIGHT} strokeWidth="1.2" />
    </>
  ),
  verify: () => (
    <>
      <path d="M12 2l8 3.2V11c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5.2Z" fill={BASE} />
      <path d="M12 2v20c-4.6-1.7-8-6-8-11V5.2Z" fill={DEEP} />
      <path
        d="M8.4 12.2l2.5 2.5 4.9-5.4"
        fill="none"
        stroke={WHITE}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  agents: () => (
    <>
      <path d="M6.5 7 17.5 9.5 10 17.5Z" fill="none" stroke={LIGHT} strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="6.5" cy="7" r="4" fill={DEEP} />
      <circle cx="17.5" cy="9.5" r="4" fill={BASE} />
      <circle cx="10" cy="17.5" r="4" fill={MID} />
    </>
  ),
  tables: () => <TablesArt />,
  templates: () => (
    <>
      <rect x="7" y="2" width="14" height="17" rx="1.5" fill={LIGHT} />
      <rect x="3" y="5" width="14" height="17" rx="1.5" fill={BASE} />
      <rect x="5.5" y="9" width="6.5" height="3" rx="1" fill={WHITE} />
      <rect x="5.5" y="14.4" width="9" height="1.6" rx="0.8" fill={LIGHT} />
      <rect x="5.5" y="17.4" width="5.5" height="1.6" rx="0.8" fill={LIGHT} />
    </>
  ),
};

/** A review table: a header row, the first column for documents, one flagged cell. */
function TablesArt() {
  const clip = useId();
  const cols = [2.5, 9.17, 15.83];
  const rows = [8.5, 15];
  return (
    <>
      <clipPath id={clip}>
        <rect x="2.5" y="3.5" width="19" height="17" rx="1.5" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect x="2.5" y="3.5" width="19" height="4" fill={BASE} />
        {rows.map((y, r) =>
          cols.map((x, c) => (
            <rect
              key={`${r}-${c}`}
              x={x}
              y={y}
              width="5.67"
              height="5.5"
              fill={c === 0 ? LIGHT : r === 1 && c === 1 ? MID : PALE}
            />
          )),
        )}
      </g>
    </>
  );
}
