"use client";

import { isDirect, type SidebarPart } from "@spector/core/messages";
import { useState, type DragEvent } from "react";
import type { SidebarRow } from "@/server/messages/sidebar";
import type { ArrangedApi } from "./arranged";
import { useTouch } from "./phone";

/** Its own kind of thing: dropped in a field, it isn't text. */
const KIND = "application/x-spector-sidebar";

type Part = SidebarPart<SidebarRow>;

/** Moves the sidebar's conversations from section to section, and its owner's sections among each other, with a mouse. */
export function useDrag({ sections, place, move }: ArrangedApi) {
  // A finger holds a row for its menu.
  const touch = useTouch();
  const [dragged, setDragged] = useState<{ row: SidebarRow } | { section: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ids = sections.map((s) => s.id);

  const from = (what: NonNullable<typeof dragged>) => ({
    draggable: !touch,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(KIND, "");
      e.dataTransfer.effectAllowed = "move";
      setDragged(what);
    },
    onDragEnd: () => {
      setDragged(null);
      setOver(null);
    },
  });
  /** What dropping it on a section does. Nothing, where it doesn't go. */
  const landing = (p: Part): (() => void) | null => {
    if (!dragged) return null;
    if ("row" in dragged) {
      const { row } = dragged;
      const home = isDirect(row.kind) ? "direct" : "channels";
      const at = row.sectionId && ids.includes(row.sectionId) ? row.sectionId : home;
      return p.key !== at && (p.own || p.key === home) ? () => place(row.id, p.own ? p.key : null) : null;
    }
    const [was, to] = [ids.indexOf(dragged.section), ids.indexOf(p.key)];
    if (p.key === dragged.section || (to < 0 && p.key !== "channels")) return null;
    // It takes the place of the one it's dropped on. On Channels it goes last.
    return () => move(dragged.section, to < 0 ? null : was < to ? (ids[to + 1] ?? null) : p.key);
  };
  return {
    over,
    row: (row: SidebarRow) => from({ row }),
    heading: (p: Part) => from({ section: p.key }),
    target: (p: Part) => ({
      onDragOver: (e: DragEvent) => {
        if (!landing(p)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (over !== p.key) setOver(p.key);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((at) => (at === p.key ? null : at));
      },
      onDrop: (e: DragEvent) => {
        const land = landing(p);
        if (!land) return;
        e.preventDefault();
        setOver(null);
        setDragged(null);
        land();
      },
    }),
  };
}
