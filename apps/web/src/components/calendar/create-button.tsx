"use client";

import { ChevronDown, Flag, Plus, Users } from "lucide-react";
import { Button, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui";

/** Create, at the top of the left column, or floating over the calendar where a narrow screen has no column. */
export function CreateButton({ floating = false, onCreate }: { floating?: boolean; onCreate: (kind: "meeting" | "deadline") => void }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        {floating ? (
          <button
            type="button"
            aria-label="Create"
            className="grid size-14 place-items-center rounded-lg bg-cta text-cta-fg shadow-float outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-2"
          >
            <Plus aria-hidden className="size-6" />
          </button>
        ) : (
          <Button variant="primary" className="w-fit">
            <Plus aria-hidden className="size-4" />
            Create
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
        )}
      </MenuTrigger>
      <MenuContent align={floating ? "end" : "start"} side={floating ? "top" : "bottom"}>
        <MenuItem onSelect={() => onCreate("meeting")}>
          <Users aria-hidden className="text-icon" />
          Event
        </MenuItem>
        <MenuItem onSelect={() => onCreate("deadline")}>
          <Flag aria-hidden className="text-icon" />
          Deadline
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
