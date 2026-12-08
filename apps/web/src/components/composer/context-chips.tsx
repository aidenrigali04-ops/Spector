"use client";

import { Chip } from "@/components/ui";
import type { ComposerChip } from "@/lib/composer-state";
import { Briefcase, ClipboardPaste, FileText } from "lucide-react";
import { useRef } from "react";

/**
 * What the next check or answer will read: attached files, pasted briefs and, in a chat, its matter. After a chip is removed, focus moves
 * to the next chip's remove button (or the previous one), and to the input when none is left, so it
 * never falls to <body>.
 */
export function ContextChips({
  chips,
  onRemove,
  focusInput,
}: {
  chips: ComposerChip[];
  onRemove: (id: string) => void;
  focusInput: () => void;
}) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  function remove(index: number) {
    const chip = chips[index];
    if (!chip) return;
    const neighbour = chips[index + 1] ?? chips[index - 1];
    onRemove(chip.id);
    const target = neighbour ? buttons.current.get(neighbour.id) : undefined;
    if (target) target.focus();
    else focusInput();
  }

  if (chips.length === 0) return null;
  return (
    <ul
      aria-label="In context"
      data-testid="context-chips"
      className="flex flex-wrap gap-2 px-1 pt-1"
    >
      {chips.map((chip, i) => (
        <li key={chip.id} className="max-w-full">
          <Chip
            label={chip.name}
            detail={chip.detail}
            removeLabel={chip.removeLabel}
            icon={
              chip.kind === "file" || chip.kind === "stored" ? (
                <FileText />
              ) : chip.kind === "matter" ? (
                <Briefcase />
              ) : (
                <ClipboardPaste />
              )
            }
            // A chat's matter is fixed once the chat has a message.
            onRemove={chip.kind === "matter" && chip.locked ? undefined : () => remove(i)}
            removeRef={(el) => {
              if (el) buttons.current.set(chip.id, el);
              else buttons.current.delete(chip.id);
            }}
          />
        </li>
      ))}
    </ul>
  );
}
