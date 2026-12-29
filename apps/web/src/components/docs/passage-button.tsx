import type { PassageLink } from "@spector/core/docs";
import { clsx } from "clsx";
import { FOCUS_RING } from "../ui";

const SHOWN = 44;
/** "4.2 Rent is $14,800 a month…": the number the page draws, and the passage's first words. */
export function PassageButton({ link, onGoTo }: { link: PassageLink; onGoTo: (link: PassageLink) => void }) {
  const words = link.text.replace(/\s+/g, " ").trim();
  const start = words.length > SHOWN ? `${words.slice(0, SHOWN).replace(/\s+\S*$/, "")}…` : words;
  return (
    <button
      type="button"
      title={words.slice(0, 400)}
      aria-label={`Go to ${link.label ? `${link.label} ` : ""}${start || "the footnote"}`}
      onClick={() => onGoTo(link)}
      className={clsx("max-w-full truncate rounded-sm text-left text-xs text-cta-ink underline-offset-2 hover:underline", FOCUS_RING)}
    >
      {link.label ? <span className="tabular-nums">{link.label} </span> : null}
      {start || "Footnote"}
    </button>
  );
}
