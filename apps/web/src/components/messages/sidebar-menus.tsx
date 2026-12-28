"use client";

import { isDirect, type NotifyLevel, type SidebarPart, type SidebarSort } from "@spector/core/messages";
import { ArrowDown, ArrowUp, Bell, BellOff, BellRing, CheckCheck, ChevronDown, Files, FolderInput, Hash, Info, Link2, ListFilter, LogOut, Pencil, Plus, Settings2, SquarePen, Trash2, Users } from "lucide-react";
import { useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from "@/components/ui";
import type { SidebarRow } from "@/server/messages/sidebar";
import type { ArrangedApi } from "./arranged";
import { useAsk, type Asked } from "./ask";
import { LEVELS, usualLevel } from "./channel-details";
import { useGo } from "./connection";
import { useTouch } from "./phone";

/* The sidebar's menus: a conversation's, a section's, and the firm's over them all. */

/** What a menu is for, and where it's open. */
export type MenuOf = { x: number; y: number } & ({ row: SidebarRow } | { part: SidebarPart<SidebarRow> });

interface PointMenuProps {
  of: MenuOf | null;
  open: boolean;
  label: string;
  onClose: () => void;
  /** Gives the keyboard back, when what was chosen didn't take it. */
  back: () => void;
  children: React.ReactNode;
}

/** A menu that's open at a point, for whatever was pointed at. */
export function PointMenu({ of, open, label, onClose, back, children }: PointMenuProps) {
  // Under a finger that's still down it keeps the page from taking the lift for a tap.
  const touch = useTouch();
  return (
    <Menu open={open} modal={touch} onOpenChange={(o) => !o && onClose()}>
      <MenuTrigger asChild>
        <span aria-hidden className="pointer-events-none fixed size-0" style={{ left: of?.x, top: of?.y }} />
      </MenuTrigger>
      <MenuContent
        // Beside the pointer, which is over nothing in it yet.
        side="right"
        sideOffset={2}
        aria-label={label}
        aria-labelledby={undefined}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (document.activeElement === document.body) back();
        }}
        className="w-60"
      >
        {children}
      </MenuContent>
    </Menu>
  );
}

const USUAL = "usual";
const OUTSIDE = "outside";

export interface RowItemsProps {
  row: SidebarRow;
  sidebar: ArrangedApi;
  /** When the viewer is notified, unless they chose otherwise for a conversation. */
  usual: NotifyLevel;
  onDetails: () => void;
  onLeave: () => void;
  onNewSection: () => void;
}

/** What can be done with a conversation from the sidebar. Its details have the same. */
export function RowItems({ row, sidebar, usual, onDetails, onLeave, onNewSection }: RowItemsProps) {
  const { notify } = useShell();
  const direct = isDirect(row.kind);
  const at = sidebar.sections.some((s) => s.id === row.sectionId) ? row.sectionId! : OUTSIDE;
  const copyLink = () =>
    void navigator.clipboard
      ?.writeText(`${location.origin}/messages/${row.id}`)
      .then(() => notify("Link copied"))
      .catch(() => notify("The link couldn’t be copied.", { tone: "danger" }));
  return (
    <>
      {row.unread || row.mentions ? (
        <MenuItem onSelect={() => sidebar.read(row.id)}>
          <CheckCheck aria-hidden />
          Mark as read
        </MenuItem>
      ) : null}
      <MenuItem onSelect={() => sidebar.mute(row.id, !row.muted)}>
        {row.muted ? <Bell aria-hidden /> : <BellOff aria-hidden />}
        {row.muted ? "Unmute" : "Mute"}
      </MenuItem>
      <MenuSub>
        <MenuSubTrigger>
          <BellRing aria-hidden />
          Notify me about
        </MenuSubTrigger>
        <MenuSubContent className="w-56">
          <MenuRadioGroup value={row.notify ?? USUAL} onValueChange={(v) => sidebar.level(row.id, v === USUAL ? null : (v as NotifyLevel))}>
            <MenuRadioItem value={USUAL}>
              <span className="truncate">
                Default<span className="text-muted">: {usualLevel(usual, direct).toLowerCase()}</span>
              </span>
            </MenuRadioItem>
            {(Object.keys(LEVELS) as NotifyLevel[]).map((l) => (
              <MenuRadioItem key={l} value={l}>
                {LEVELS[l]}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuSubContent>
      </MenuSub>
      <MenuSub>
        <MenuSubTrigger>
          <FolderInput aria-hidden />
          Move to
        </MenuSubTrigger>
        <MenuSubContent className="w-56">
          <MenuRadioGroup value={at} onValueChange={(v) => sidebar.place(row.id, v === OUTSIDE ? null : v)}>
            {sidebar.sections.map((s) => (
              <MenuRadioItem key={s.id} value={s.id}>
                <span className="truncate">{s.name}</span>
              </MenuRadioItem>
            ))}
            <MenuRadioItem value={OUTSIDE}>{direct ? "Direct messages" : "Channels"}</MenuRadioItem>
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuItem onSelect={onNewSection}>
            <Plus aria-hidden />
            New section
          </MenuItem>
        </MenuSubContent>
      </MenuSub>
      <MenuSeparator />
      <MenuItem onSelect={copyLink}>
        <Link2 aria-hidden />
        Copy link
      </MenuItem>
      <MenuItem onSelect={onDetails}>
        <Info aria-hidden />
        Details
      </MenuItem>
      {direct || row.kind === "general" ? null : (
        <>
          <MenuSeparator />
          <MenuItem destructive onSelect={onLeave}>
            <LogOut aria-hidden />
            Leave channel
          </MenuItem>
        </>
      )}
    </>
  );
}

export interface SectionItemsProps {
  part: SidebarPart<SidebarRow>;
  sidebar: ArrangedApi;
  /** What has the keyboard again after something it asks for. */
  from: () => HTMLElement | null;
  onNewSection: () => void;
  onRename: () => void;
  onDelete: () => void;
}

/** What can be done with a section: one of the viewer's own, or Channels and Direct messages. */
export function SectionItems({ part, sidebar, from, onNewSection, onRename, onDelete }: SectionItemsProps) {
  const { ask } = useAsk();
  const go = useGo();
  const ids = sidebar.sections.map((s) => s.id);
  const at = ids.indexOf(part.key);
  return (
    <>
      {part.own ? (
        <>
          <MenuItem onSelect={onRename}>
            <Pencil aria-hidden />
            Rename
          </MenuItem>
          {at > 0 ? (
            <MenuItem onSelect={() => sidebar.move(part.key, ids[at - 1]!)}>
              <ArrowUp aria-hidden />
              Move up
            </MenuItem>
          ) : null}
          {at < ids.length - 1 ? (
            <MenuItem onSelect={() => sidebar.move(part.key, ids[at + 2] ?? null)}>
              <ArrowDown aria-hidden />
              Move down
            </MenuItem>
          ) : null}
        </>
      ) : part.key === "direct" ? (
        <MenuItem onSelect={() => ask({ what: "message" }, from())}>
          <SquarePen aria-hidden />
          New message
        </MenuItem>
      ) : (
        <>
          <MenuItem onSelect={() => ask({ what: "channel" }, from())}>
            <Plus aria-hidden />
            Create a channel
          </MenuItem>
          <MenuItem onSelect={() => go("/messages/channels")}>
            <Hash aria-hidden />
            Browse channels
          </MenuItem>
        </>
      )}
      <MenuItem onSelect={onNewSection}>
        <Plus aria-hidden />
        New section
      </MenuItem>
      {part.own ? (
        <>
          <MenuSeparator />
          <MenuItem destructive onSelect={onDelete}>
            <Trash2 aria-hidden />
            Delete section
          </MenuItem>
        </>
      ) : null}
    </>
  );
}

const SORTS: { value: SidebarSort; label: string }[] = [
  { value: "name", label: "By name" },
  { value: "recent", label: "Latest first" },
];

/** The firm's name over the sidebar, and what can be set and made from there. */
export function FirmMenu({ firmName, sidebar, onNewSection }: { firmName: string; sidebar: ArrangedApi; onNewSection: () => void }) {
  const { ask } = useAsk();
  const go = useGo();
  const button = useRef<HTMLButtonElement>(null);
  /** Something was chosen that takes the keyboard. */
  const [taken, setTaken] = useState(false);
  const asking = (what: Asked) => {
    setTaken(true);
    ask(what, button.current);
  };
  return (
    <Menu onOpenChange={(open) => open && setTaken(false)}>
      <MenuTrigger asChild>
        <button ref={button} type="button" className="-ml-1.5 flex h-8 max-w-full items-center gap-0.5 rounded-md pr-0.5 pl-1.5 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
          <span title={firmName} className="truncate">
            {firmName}
          </span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
        </button>
      </MenuTrigger>
      <MenuContent className="w-64" onCloseAutoFocus={(e) => taken && e.preventDefault()}>
        <MenuItem onSelect={() => sidebar.onlyUnreads(!sidebar.unreadsOnly)}>
          <ListFilter aria-hidden />
          {sidebar.unreadsOnly ? "Show all conversations" : "Show unread conversations only"}
        </MenuItem>
        <MenuLabel>Sort channels</MenuLabel>
        <MenuRadioGroup value={sidebar.sort} onValueChange={(v) => sidebar.sortBy(v as SidebarSort)}>
          {SORTS.map((s) => (
            <MenuRadioItem key={s.value} value={s.value}>
              {s.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem
          onSelect={() => {
            setTaken(true);
            onNewSection();
          }}
        >
          <Plus aria-hidden />
          New section
        </MenuItem>
        <MenuItem onSelect={() => asking({ what: "channel" })}>
          <Plus aria-hidden />
          Create a channel
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => go("/messages/channels")}>
          <Hash aria-hidden />
          Channels
        </MenuItem>
        {/* In a wide window the rail has these. */}
        <MenuItem className="md:hidden" onSelect={() => go("/messages/files")}>
          <Files aria-hidden />
          Files
        </MenuItem>
        <MenuItem className="md:hidden" onSelect={() => go("/messages/people")}>
          <Users aria-hidden />
          People
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => asking({ what: "preferences" })}>
          <Settings2 aria-hidden />
          Preferences
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
