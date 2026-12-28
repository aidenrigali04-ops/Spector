import { brandTheme, type BrandFontId } from "@spector/core";
import { clsx } from "clsx";
import { CircleAlert, Loader2 } from "lucide-react";
import { useId, type ComponentProps, type CSSProperties, type ReactNode, type Ref } from "react";
import { BRAND_FONT_VARIABLES } from "@/lib/brand-fonts";

/*
 * What a firm's own pages are made of, for people outside the firm: its intake form and its client portal, in its
 * published brand. Styled through brandTheme()'s variables and fixed light colours, as the brand previews are: a
 * firm's page looks the same whatever the visitor's device theme.
 */

export const INK = "text-[#161a24]";
export const MUTED = "text-[#545d6e]";
export const CARD = "rounded-lg border border-[#dfe3ea] bg-white";
export const FIELD =
  "w-full rounded-md border-[1.5px] border-[#8a93a3] bg-white px-4 text-[17px] text-[#161a24] outline-none placeholder:text-[#6b7484] focus-visible:border-[var(--brand)] focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] aria-invalid:border-[#c41d3a]";
const FOCUS = "outline-offset-2 outline-[var(--brand-soft-text)] focus-visible:outline-2";
const BUTTON = `inline-flex min-h-[54px] items-center justify-center gap-2 rounded-md bg-[var(--brand)] px-6 text-center text-[17px] font-semibold text-[var(--brand-on)] hover:bg-[var(--brand-hover)] aria-disabled:opacity-70 ${FOCUS}`;
/** The shade kept for text on the brand's own tint, so it reads on white whatever the colour. */
export const BRAND_LINK = "rounded-sm font-semibold text-[var(--brand-soft-text)] underline-offset-[3px] hover:underline focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] focus-visible:outline-none";

/** The brand a firm's page is drawn in. */
export interface FirmBrand {
  firm: string;
  color: string;
  font: BrandFontId;
  footer: string;
  privacy_url: string | null;
  /** The logo for a light background, as a data URL. */
  logo: string | null;
}

/** The firm's colour and typeface, on everything inside. */
export function FirmTheme({ brand, ref, children }: { brand: FirmBrand; ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  const theme = { ...brandTheme(brand), fontFamily: "var(--brand-font)" } as CSSProperties;
  return (
    <div ref={ref} style={theme} className={clsx("flex flex-1 flex-col", BRAND_FONT_VARIABLES, INK)}>
      {children}
    </div>
  );
}

export function FirmMark({ brand }: { brand: FirmBrand }) {
  if (brand.logo) {
    // eslint-disable-next-line @next/next/no-img-element -- a data URL from the firm's published kit
    return <img src={brand.logo} alt={brand.firm} className="h-10 w-auto max-w-[220px] object-contain object-left" />;
  }
  return <p className="text-lg font-semibold text-[var(--brand)]">{brand.firm}</p>;
}

export function FirmFooter({ brand, className = "max-w-xl" }: { brand: FirmBrand; className?: string }) {
  return (
    <footer className={clsx("mx-auto w-full px-5 pb-8 text-[15px] leading-6", className, MUTED)}>
      {brand.footer ? <p className="whitespace-pre-line">{brand.footer}</p> : null}
      {brand.privacy_url ? (
        <a href={brand.privacy_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block underline underline-offset-2">
          Privacy policy
        </a>
      ) : null}
    </footer>
  );
}

/** A labelled field with its hint, or what's wrong with it. */
export function FirmField({
  label,
  error,
  hint,
  optional,
  children,
}: {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[16px] font-semibold">
        {label}
        {optional ? <span className={clsx("ml-0.5 font-normal", MUTED)}> Optional</span> : null}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": note ? noteId : undefined })}
      {note ? (
        <p id={noteId} className={clsx("flex items-start gap-1.5 text-[15px] leading-6", error ? "text-[#a3172f]" : MUTED)}>
          {error ? <CircleAlert aria-hidden className="mt-1 size-4 shrink-0" /> : null}
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** What went wrong with the whole form. */
export function FirmAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-md bg-[#fdf0f2] px-4 py-3 text-[16px] text-[#a3172f]">
      <CircleAlert aria-hidden className="mt-1 size-4 shrink-0" />
      {children}
    </p>
  );
}

/** The one button a form is sent with, in the firm's colour. Pressed twice, it sends once: the form checks `busy`. */
export function FirmButton({ busy = false, className, children, ...props }: { busy?: boolean } & ComponentProps<"button">) {
  return (
    <button aria-disabled={busy} className={clsx(BUTTON, className)} {...props}>
      {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

/** The same, for somewhere to go. */
export const firmButtonClass = (className?: string) => clsx(BUTTON, className);
/** Somewhere to go that isn't the first thing to do: outlined in the firm's colour. */
export const outlineButtonClass = (className?: string) =>
  clsx(
    "inline-flex min-h-[50px] items-center justify-center gap-2 rounded-md border-[1.5px] border-[var(--brand-soft-text)] bg-white px-5 text-center text-[16px] font-semibold text-[var(--brand-soft-text)] hover:bg-[var(--brand-soft)]",
    FOCUS,
    className,
  );
/** A button beside it, for what isn't the next thing to do. */
export const quietButtonClass = (className?: string) =>
  clsx(
    "inline-flex min-h-[50px] items-center justify-center gap-2 rounded-md border-[1.5px] border-[#c4cad5] bg-white px-5 text-center text-[16px] font-semibold hover:bg-[#f1f3f6] aria-disabled:opacity-70",
    FOCUS,
    className,
  );
