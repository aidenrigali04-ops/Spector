import { ProductLogo, SpectorMark } from "@/components/brand/logos";
import { INTEGRATIONS } from "@/components/integrations/integrations";
import { IntegrationLogo } from "@/components/integrations/logos";
import { initialsOf } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { SmartChip } from "@/lib/smart/chips";
import { Mail } from "lucide-react";

/*
 * The picture on a chip, in the box, in the lists that offer it and in a sent message. A person is their initials (ink
 * for a colleague, blue for anyone else); a record is its product's logo; a day is the calendar turned to it; an app
 * is its own logo, in grey while it can't be connected.
 */

/** What only the box knows: who works here, and who is on the other side of what it's about to write. */
export type Side = "colleague" | "other" | null;

/** What a picture says is drawn, not written, so a sentence never holds it: read, copied or searched. In shares of the picture's height, whatever size it's shown at. */
const DRAWN = "inline-flex shrink-0 [container-type:size] forced-color-adjust-none before:content-[attr(data-initials)]";
const INITIALS = "items-center justify-center rounded-full font-semibold before:text-[42cqh]/[1]";
/** On the page of the calendar's logo, as it writes its own (brand/logos.tsx). */
const DAY = "relative before:absolute before:inset-x-0 before:text-center before:font-bold before:tracking-[-0.035em] before:text-logo-deep";

export function ChipFace({ chip, side = null, stop = false, size = 20, className }: { chip: Pick<SmartChip, "kind" | "id" | "label" | "date">; side?: Side; stop?: boolean; size?: number; className?: string }) {
  const circle = (fill: string, said: string) => <span aria-hidden data-initials={said} style={{ width: size, height: size }} className={cn(DRAWN, INITIALS, fill, className)} />;
  if (stop) return circle("bg-danger-fill text-white", "!");
  switch (chip.kind) {
    case "person":
      return circle(side === "colleague" ? "bg-ink text-paper" : side === "other" ? "bg-warn text-paper" : "bg-logo-base text-white", initialsOf(chip.label));
    case "client":
      return <ProductLogo product="clients" size={size} className={className} />;
    case "matter":
      return <ProductLogo product="matters" size={size} className={className} />;
    case "document":
      return <ProductLogo product="docs" size={size} className={className} />;
    case "date": {
      const day = chip.date ? Number(chip.date.slice(8)) : null;
      return (
        <span aria-hidden data-initials={day ?? ""} style={{ width: size, height: size }} className={cn(DRAWN, DAY, (day ?? 0) > 9 ? "before:top-[46.5cqh] before:text-[35.4cqh]/[1]" : "before:top-[43cqh] before:text-[39.6cqh]/[1]", className)}>
          <ProductLogo product="calendar" day={null} className="size-full" />
        </span>
      );
    }
    case "case":
      return <ProductLogo product="verify" size={size} className={className} />;
    case "chat":
      return <SpectorMark size={size} className={className} />;
    case "app": {
      const tool = INTEGRATIONS.find((t) => t.id === chip.id);
      if (!tool) return <Mail aria-hidden style={{ width: size * 0.9, height: size * 0.9 }} className={cn("shrink-0 text-icon", className)} />;
      return (
        <span aria-hidden style={{ width: size, height: size }} className={cn("inline-flex shrink-0 overflow-hidden rounded-xs", className)}>
          <IntegrationLogo tool={tool} className="size-full" />
        </span>
      );
    }
  }
}
