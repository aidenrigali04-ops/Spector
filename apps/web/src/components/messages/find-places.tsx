"use client";

import { conversationsFor, isUnread, namedBy } from "@spector/core/messages";
import { Hash, Lock, MessageCircle, Users } from "lucide-react";
import { useEffect } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Avatar } from "@/components/ui";
import { listChannels } from "@/server/messages/channel-actions";
import type { ChannelsShown } from "@/server/messages/channels";
import type { Person } from "@/server/messages/panels";
import { openDirect } from "@/server/messages/people-actions";
import type { SidebarRow } from "@/server/messages/sidebar";
import { useGo } from "./connection";
import { offerFinder, type FoundPlace } from "./finder";
import { useLive } from "./live";
import { offline } from "./use-messages";

/** How many of each are offered: with nothing typed, and with a name begun. */
const BLANK = 5;
const TYPED = 6;
const FEW = 4;

export interface Places {
  rows: SidebarRow[];
  /** Everyone in the firm, you among them. */
  people: Person[];
  me: string;
  /** The conversation on screen. */
  open: string | null;
}

/** Offers ⌘K the conversations in the sidebar, the colleagues you've no conversation with yet, and the channels you aren't in. */
export function useOfferPlaces({ rows, people, me, open }: Places): void {
  const go = useGo();
  const { notify } = useShell();
  const { reload } = useLive();
  useEffect(() => {
    const write = async (id: string) => {
      const r = await openDirect(id === me ? [] : [id]).catch(offline("The conversation wasn’t opened."));
      if (!r.ok) return notify(r.error, { tone: "danger" });
      go(`/messages/${r.data}`);
      // The sidebar has it from now on.
      reload();
    };
    const conversation = (r: SidebarRow): FoundPlace => {
      const Icon = r.kind === "dm" ? MessageCircle : r.kind === "group_dm" ? Users : r.isPrivate ? Lock : Hash;
      return { id: r.id, label: r.label, detail: isUnread(r) ? "Unread" : undefined, art: r.peerId ? <Avatar name={r.label} size="xs" /> : <Icon />, run: () => go(`/messages/${r.id}`) };
    };
    const known = new Set(rows.flatMap((r) => (r.kind === "dm" ? [r.peerId ?? me] : [])));
    offerFinder({
      here: (typed) => [
        ...conversationsFor(rows, typed, open, typed ? TYPED : BLANK).map(conversation),
        ...people
          .filter((p) => !known.has(p.id) && namedBy(typed, p.label))
          .slice(0, FEW)
          .map((p): FoundPlace => ({ id: p.id, label: p.label, detail: p.id === me ? "You" : (p.hint ?? "New message"), art: <Avatar name={p.label} size="xs" />, run: () => void write(p.id) })),
      ],
      more: async (typed) => {
        const ask = async (show: ChannelsShown, most: number) => {
          const r = await listChannels({ words: typed.replace(/^#/, ""), show, after: null }, most).catch(offline(""));
          return r.ok ? r.data.channels : [];
        };
        const others = (await ask("all", TYPED + FEW)).filter((c) => !rows.some((x) => x.id === c.id)).slice(0, FEW);
        // A closed matter's channel is archived, and still looked for.
        if (others.length < FEW) others.push(...(await ask("archived", FEW - others.length)));
        return others.map((c) => ({ id: c.id, label: c.name, detail: c.archived ? "Archived" : "You aren’t in it", art: c.kind === "private" ? <Lock /> : <Hash />, run: () => go(`/messages/${c.id}`) }));
      },
    });
  }, [rows, people, me, open, go, notify, reload]);
  useEffect(() => () => offerFinder(null), []);
}
