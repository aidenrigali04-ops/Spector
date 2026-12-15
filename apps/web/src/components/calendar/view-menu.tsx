"use client";

import { VIEW, viewsFor, type CalendarView } from "@spector/core";
import { ChevronDown } from "lucide-react";
import { Button, Kbd, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui";

/** The view on screen, and the others a click or a key away, as at Google Calendar's top right. */
export function ViewMenu({ view, phone, onView }: { view: CalendarView; phone: boolean; onView: (view: CalendarView) => void }) {
  const listed = viewsFor(phone);
  // A link made on a computer may open a phone on 4 days: the menu still says where it is.
  const views = listed.includes(view) ? listed : [...listed, view];
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="secondary" size="sm" aria-label={`View: ${VIEW[view].label}`}>
          {VIEW[view].label}
          <ChevronDown aria-hidden className="size-3.5 text-icon" />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuRadioGroup value={view} onValueChange={(next) => onView(next as CalendarView)}>
          {views.map((v) => (
            <MenuRadioItem key={v} value={v} aria-keyshortcuts={VIEW[v].key}>
              {VIEW[v].label}
              <span aria-hidden className="ml-auto flex">
                <Kbd>{VIEW[v].key.toUpperCase()}</Kbd>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
