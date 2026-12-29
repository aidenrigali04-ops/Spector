"use client";

import { SpectorMark } from "@/components/brand/logos";
import { IconButton, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui";

/** What Spector can do with a conversation or a thread, in its header: a button for one thing, a menu for more. */
export function SpectorMenu({ choices }: { choices: { name: string; does: () => void }[] }) {
  const [only, ...more] = choices;
  if (!only) return null;
  if (!more.length)
    return (
      <IconButton label={only.name} onClick={only.does}>
        <SpectorMark size={16} />
      </IconButton>
    );
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton label="Ask Spector">
          <SpectorMark size={16} />
        </IconButton>
      </MenuTrigger>
      <MenuContent align="end">
        {choices.map((c) => (
          <MenuItem key={c.name} onSelect={c.does}>
            {c.name}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
