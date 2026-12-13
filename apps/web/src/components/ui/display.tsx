import { clsx } from "clsx";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

/*
 * Things that show state: badges, status, avatars, keys, skeletons, empty states and callouts.
 * None of them need the browser, so server components can use them directly.
 */

const BADGE = {
  neutral: "bg-surface text-ink-2",
  blue: "bg-cta-soft text-cta-ink",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  outline: "border border-line text-ink-2",
} as const;

export type BadgeTone = keyof typeof BADGE;

/** A short label on a record: a stage, a role, a count. Sentence case, never shouted. */
export function Badge({
  tone = "neutral",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone?: BadgeTone }) {
  return (
    <span
      {...props}
      className={clsx(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3",
        BADGE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const STATUS = {
  verified: { dot: "bg-ok-mark", text: "text-ok", label: "Verified" },
  review: { dot: "bg-warn-mark", text: "text-warn", label: "Needs review" },
  failed: { dot: "bg-danger-mark", text: "text-danger", label: "Not found" },
  unchecked: { dot: "bg-faint", text: "text-muted", label: "Not checked" },
  active: { dot: "bg-cta", text: "text-cta-ink", label: "In progress" },
} as const;

export type StatusKind = keyof typeof STATUS;

/** A dot and a word for the state of a check, a signature, an invoice. The word carries the meaning; the dot helps scanning. */
export function Status({
  kind,
  children,
  className,
}: {
  kind: StatusKind;
  children?: React.ReactNode;
  className?: string;
}) {
  const s = STATUS[kind];
  return (
    <span
      className={clsx("inline-flex items-center gap-1.5 text-sm font-medium", s.text, className)}
    >
      <span aria-hidden className={clsx("size-1.5 shrink-0 rounded-full", s.dot)} />
      {children ?? s.label}
    </span>
  );
}

/*
 * Avatars. People are round; organizations are square (see Monogram). Each person keeps one
 * tint from the brand's blue family, chosen from their name, so a face is recognizable at a
 * glance in lists without adding colors to the system.
 */
const TINTS = [
  "bg-[#dbe5ff] text-[#1a3fd1]",
  "bg-[#2457f5] text-white",
  "bg-[#e6e9ef] text-[#3d4656]",
  "bg-[#a8c0ff] text-[#0e1422]",
  "bg-[#1a3fd1] text-white",
  "bg-[#eef3ff] text-[#1d47d1]",
] as const;

function tintFor(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

const AVATAR_SIZE = {
  xs: "size-5 text-2xs tracking-tight",
  sm: "size-[22px] text-2xs tracking-tight",
  md: "size-7 text-[11px]",
  lg: "size-9 text-[13px]",
  xl: "size-14 text-[19px]",
} as const;

/**
 * Initials are drawn by CSS rather than written into the page. They're decoration: nobody should
 * select, copy or find-in-page "MO" beside Marcus Ortiz's name, and they mustn't count toward the
 * visible label of the button or row they sit in (WCAG 2.5.3, label in name).
 */
const INITIALS = "before:content-[attr(data-initials)]";

export function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

export function Avatar({
  name,
  initials,
  size = "md",
  className,
}: {
  /** The person's name. Picks the initials and the tint. */
  name?: string;
  /** Override the initials. */
  initials?: string;
  size?: keyof typeof AVATAR_SIZE;
  className?: string;
}) {
  const label = initials ?? (name ? initialsOf(name) : "");
  return (
    <span
      aria-hidden
      data-initials={label}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-[0.01em] select-none",
        INITIALS,
        tintFor(name ?? label),
        AVATAR_SIZE[size],
        className,
      )}
    />
  );
}

/** A square monogram tile for a firm or a client company. Square because organizations aren't people. */
export function Monogram({
  letter,
  name,
  className,
}: {
  letter?: string;
  name?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-initials={letter ?? name?.[0]?.toUpperCase()}
      className={clsx(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-sm border border-line bg-paper text-2xs font-semibold text-ink-2 select-none",
        INITIALS,
        className,
      )}
    />
  );
}

/** A keyboard key, drawn like one. */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={clsx(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-xs border border-line bg-paper px-1 font-sans text-2xs font-medium text-muted tabular-nums shadow-[inset_0_-1px_0_var(--line)]",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/** A placeholder in the shape of what's loading. It breathes rather than sweeps: calmer on a full screen. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx("block rounded-sm bg-surface-strong animate-breathe", className)}
    />
  );
}

/** An empty view is an invitation to act: say what goes here and give the one way to start. */
export function EmptyState({
  art,
  title,
  children,
  action,
  className,
}: {
  art?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "mx-auto flex max-w-sm flex-col items-center px-6 py-14 text-center",
        className,
      )}
    >
      {art ? <div className="mb-4">{art}</div> : null}
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children ? <p className="mt-1.5 text-sm text-muted">{children}</p> : null}
      {action ? <div className="mt-5 flex items-center gap-2">{action}</div> : null}
    </div>
  );
}

const CALLOUT = {
  info: { box: "border-cta-line/70 bg-cta-soft/70", icon: "text-cta", Icon: Info },
  ok: { box: "border-[#bfe3cc] bg-ok-soft", icon: "text-ok-mark", Icon: CircleCheck },
  warn: { box: "border-warn-line bg-warn-soft", icon: "text-warn-mark", Icon: TriangleAlert },
  danger: { box: "border-[#f3c6cf] bg-danger-soft", icon: "text-danger-mark", Icon: CircleAlert },
} as const;

/** A note inside a page: what's true, why it matters, and what to do. */
export function Callout({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof CALLOUT;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const c = CALLOUT[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      className={clsx("flex gap-2.5 rounded-md border px-3 py-2.5", c.box, className)}
    >
      <c.Icon aria-hidden className={clsx("mt-0.5 size-4 shrink-0", c.icon)} />
      <div className="min-w-0 flex-1 text-sm">
        {title ? <p className="font-medium text-ink">{title}</p> : null}
        {children ? <div className={clsx("text-ink-2", title && "mt-0.5")}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0 self-center">{action}</div> : null}
    </div>
  );
}

/**
 * A toast: a quiet confirmation at the bottom of the screen ("Saved to Acme Corp"), with an undo
 * or a link when there is one. Toasts never carry the only copy of anything important.
 */
export function ToastCard({
  tone = "ok",
  children,
  action,
  className,
  ...rest
}: {
  tone?: "ok" | "info" | "danger";
  children: React.ReactNode;
  action?: React.ReactNode;
} & Omit<React.ComponentProps<"div">, "children">) {
  const Icon = tone === "ok" ? CircleCheck : tone === "danger" ? CircleAlert : Info;
  return (
    <div
      {...rest}
      className={clsx(
        "pointer-events-auto flex max-w-md items-center gap-2.5 rounded-lg bg-card py-2.5 pr-2.5 pl-3 text-sm text-ink shadow-float animate-rise",
        className,
      )}
    >
      <Icon
        aria-hidden
        className={clsx(
          "size-4 shrink-0",
          tone === "ok" ? "text-ok-mark" : tone === "danger" ? "text-danger-mark" : "text-cta",
        )}
      />
      <span className="min-w-0 flex-1">{children}</span>
      {action ? (
        <span className="shrink-0 pl-1 text-sm font-medium text-cta-ink">{action}</span>
      ) : null}
    </div>
  );
}
