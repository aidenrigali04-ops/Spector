"use client";

import { reorder, type NotifyLevel, type SidebarSort } from "@spector/core/messages";
import { useMemo, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import type { MessagePrefs } from "@/server/messages/prefs";
import type { Sidebar, SidebarRow } from "@/server/messages/sidebar";
import { deleteSection, orderSections, placeConversation, readConversation, savePrefs, setMuted, setNotify } from "@/server/messages/sidebar-actions";
import type { Result } from "@/server/messages/write";
import { useLive } from "./live";
import { offline } from "./use-messages";

/** The sidebar as its owner has it. */
export interface Arranged extends Pick<Sidebar, "rows" | "sections">, Pick<MessagePrefs, "sort" | "unreadsOnly" | "shut"> {}

interface Change {
  n: number;
  make: (to: Arranged) => Arranged;
  /** How often the page has been read since this was saved. Null until it is. */
  read: number | null;
}

/**
 * The sidebar, and what its owner does to it. A change shows at once, over what the server said last, until the server
 * says it too; one that's refused is taken back, with why. The first reading after it's saved may have begun before, so
 * a change is let go at the second. Before the database can keep them, they last until then.
 */
export function useArranged(data: Sidebar, prefs: MessagePrefs) {
  const { notify } = useShell();
  const { reload } = useLive();
  const [changes, setChanges] = useState<Change[]>([]);
  const count = useRef(0);
  const [was, setWas] = useState(data);
  if (was !== data) {
    setWas(data);
    setChanges((all) => all.flatMap((c) => (c.read === null ? [c] : c.read ? [] : [{ ...c, read: 1 }])));
  }
  const shown = useMemo(() => {
    const { sort, unreadsOnly, shut } = prefs;
    return changes.reduce<Arranged>((to, c) => c.make(to), { rows: data.rows, sections: data.sections, sort, unreadsOnly, shut });
  }, [data, prefs, changes]);

  const change = async (make: Change["make"], write: () => Promise<Result<unknown>>) => {
    const n = ++count.current;
    setChanges((all) => [...all, { n, make, read: null }]);
    const r = await write().catch(offline("Nothing changed."));
    setChanges((all) => (r.ok ? all.map((c) => (c.n === n ? { ...c, read: 0 } : c)) : all.filter((c) => c.n !== n)));
    if (r.ok) reload();
    else notify(r.error, { tone: "danger" });
  };
  const choose = (to: Partial<Pick<Arranged, "sort" | "unreadsOnly" | "shut">>) => void change((s) => ({ ...s, ...to }), () => savePrefs(to));
  const row = (id: string, to: Partial<SidebarRow>, write: () => Promise<Result<unknown>>) =>
    void change((s) => ({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, ...to } : r)) }), write);
  const order = (ids: string[]) =>
    void change((s) => ({ ...s, sections: [...ids.flatMap((id) => s.sections.find((x) => x.id === id) ?? []), ...s.sections.filter((x) => !ids.includes(x.id))] }), () => orderSections(ids));

  return {
    ...shown,
    /** Closes a section, or opens it. */
    toggle: (key: string) => choose({ shut: shown.shut.includes(key) ? shown.shut.filter((k) => k !== key) : [...shown.shut, key] }),
    sortBy: (sort: SidebarSort) => choose({ sort }),
    onlyUnreads: (unreadsOnly: boolean) => choose({ unreadsOnly }),
    mute: (id: string, muted: boolean) => row(id, { muted }, () => setMuted(id, muted)),
    /** When a conversation notifies its owner. Null goes by their preferences. */
    level: (id: string, notify: NotifyLevel | null) => row(id, { notify }, () => setNotify(id, notify)),
    /** Marks one read, as far as it's been shown: what comes meanwhile is new. */
    read: (id: string) => {
      const { asOf } = data;
      const seen = (r: SidebarRow) => r.id === id && !(r.lastMessageAt && Date.parse(r.lastMessageAt) > Date.parse(asOf));
      void change((s) => ({ ...s, rows: s.rows.map((r) => (seen(r) ? { ...r, unread: 0, mentions: 0 } : r)) }), () => readConversation(id, { asOf }));
    },
    /** Puts a conversation in a section, or (null) back where it began. */
    place: (id: string, sectionId: string | null) => row(id, { sectionId }, () => placeConversation(id, sectionId)),
    /** Moves a section before another, or to the end. */
    move: (id: string, before: string | null) => order(reorder(shown.sections.map((s) => s.id), id, before)),
    drop: (id: string) => void change((s) => ({ ...s, sections: s.sections.filter((x) => x.id !== id) }), () => deleteSection(id)),
  };
}

export type ArrangedApi = ReturnType<typeof useArranged>;
