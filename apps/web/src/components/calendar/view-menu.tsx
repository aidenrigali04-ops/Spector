"use client";

import { VIEW, viewsFor, type CalendarView } from "@spector/core";
import { ChevronDown, Printer } from "lucide-react";
import { useRef } from "react";
import { Button, Kbd, Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui";

/** The view on screen, the others a click or a key away, as at Google Calendar's top right, and the way to print it. */
export function ViewMenu({ view, phone, printHref, onView }: { view: CalendarView; phone: boolean; printHref: string; onView: (view: CalendarView) => void }) {
  const listed = viewsFor(phone);
  // A link made on a computer may open a phone on 4 days: the menu still says where it is.
  const views = listed.includes(view) ? listed : [...listed, view];
  // Another view takes the keyboard once it's drawn: the menu doesn't hand it back to its button.
  const picked = useRef(false);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="secondary" size="sm" aria-label={`View: ${VIEW[view].label}`}>
          {VIEW[view].label}
          <ChevronDown aria-hidden className="size-3.5 text-icon" />
        </Button>
      </MenuTrigger>
      <MenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (picked.current) e.preventDefault();
          picked.current = false;
        }}
      >
        <MenuRadioGroup
          value={view}
          onValueChange={(next) => {
            picked.current = next !== view;
            onView(next as CalendarView);
          }}
        >
          {views.map((v) => (
            <MenuRadioItem key={v} value={v} aria-keyshortcuts={VIEW[v].key}>
              {VIEW[v].label}
              <span aria-hidden className="ml-auto flex">
                <Kbd>{VIEW[v].key.toUpperCase()}</Kbd>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem asChild>
          <a href={printHref} target="_blank" rel="noopener">
            <Printer aria-hidden />
            Print or save as PDF
          </a>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
