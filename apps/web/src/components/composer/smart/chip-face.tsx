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

export function ChipFace({ chip, side = null, stop = false, size = 20, className }: { chip: Pick<SmartChip, "kind" | "id" | "label" | "date">; side?: Side; stop?: boolean; size?: number; className?: string }) {
  const circle = (fill: string, said: string) => (
    // The letters are drawn, not written: the box's text and what is copied from it never hold them.
    <span
      aria-hidden
      data-initials={said}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full leading-none font-semibold before:content-[attr(data-initials)]", fill, className)}
    />
  );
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
    case "date":
      return <ProductLogo product="calendar" size={size} className={className} day={chip.date ? Number(chip.date.slice(8)) : null} />;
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
