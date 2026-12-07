"use client";

import { MENU_ROW, MENU_SURFACE } from "@/components/ui-classic/menu";
import { cn } from "@/lib/cn";
import type { SlashCommand } from "@/lib/composer-state";

export const optionId = (listboxId: string, command: SlashCommand) => `${listboxId}-${command.id}`;

/**
 * The slash menu's listbox (WAI-ARIA combobox pattern). Focus never enters it: the input owns focus and
 * points at the active option with aria-activedescendant. Always in the DOM so the input's aria-controls
 * resolves; hidden while closed. A pointer pick uses mousedown so the input keeps focus.
 */
export function SlashMenu({
  id,
  open,
  commands,
  active,
  onPick,
}: {
  id: string;
  open: boolean;
  commands: SlashCommand[];
  active: number;
  onPick: (command: SlashCommand) => void;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Actions"
      hidden={!open}
      className={cn(MENU_SURFACE, "absolute bottom-full left-0 z-30 mb-2 w-full max-w-[320px]")}
    >
      {commands.map((command, i) => (
        <li
          key={command.id}
          id={optionId(id, command)}
          role="option"
          aria-selected={i === active}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(command);
          }}
          className={cn(
            MENU_ROW,
            "cursor-pointer flex-col gap-0",
            // Forced-colours mode drops the tint; the transparent outline is painted in the system highlight.
            i === active && "bg-accent text-accent-foreground outline-2 -outline-offset-2 outline-transparent outline-solid forced-colors:outline-[Highlight]",
          )}
        >
          <span className="text-small font-medium">{command.name}</span>
          <span className="text-caption text-muted-foreground">{command.description}</span>
        </li>
      ))}
    </ul>
  );
}
