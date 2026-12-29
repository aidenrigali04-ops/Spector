"use client";

import { clsx } from "clsx";
import {
  Archive,
  ArchiveRestore,
  Briefcase,
  ChevronDown,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useContext, useEffect, useState } from "react";
import { ProductLogo } from "../brand/logos";
import { Button, Checkbox, Dialog, Input, menuItem, menuItemDanger, menuLabel, menuSeparator } from "../ui";
import { ShellContext } from "./shell-context";
import { TopBarActions, TopBarCrumbs } from "./top-bar-crumbs";
import { SHARE_VIEW_ONLY_COPY } from "@/lib/chat-sharing";
import { HOME_PATH } from "@/lib/site-routing";

/** The chat as its menu needs it. */
export interface ChatMenuChat {
  id: string;
  title: string;
  /** The member started it. False: shared with them, read-only. */
  owned: boolean;
  /** Who shared it, for a chat that isn't the member's. */
  sharedBy?: string | null;
  pinned: boolean;
  archived: boolean;
  matter: { id: string; name: string } | null;
  /** A client chat's client (no matter chosen, D1): not filed or shared until those know about clients. */
  client?: { id: string; name: string } | null;
}

/** The ⋯ menu and its popovers: 12px corners, a soft shadow, a short fade and scale in (none under reduced motion). */
export const CHAT_MENU_SURFACE =
  "z-[var(--z-float)] min-w-52 rounded-[12px] border border-line bg-card p-1 text-sm text-ink shadow-float outline-none origin-[var(--radix-dropdown-menu-content-transform-origin)] data-[state=open]:animate-[chat-menu-in_150ms_ease-out] motion-reduce:animate-none!";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta";

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return { ok: true, message: "" };
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, message: json?.error ?? "That didn't work. Try again." };
  } catch {
    return { ok: false, message: "That didn't work. Try again." };
  }
}

/** PATCH /api/chats/<id>: one change from the menu. */
export const changeChat = (id: string, change: Record<string, unknown>) =>
  send(`/api/chats/${encodeURIComponent(id)}`, "PATCH", change);


type Pane = null | "matter" | "share" | "delete";

/** A change the menu made, so its host can follow it (the header's title, the rail's list). */
export type ChatMenuChange =
  | { kind: "pinned"; value: boolean }
  | { kind: "archived"; value: boolean }
  | { kind: "matter" }
  | { kind: "deleted" };

/**
 * The chat's menu, the same wherever it opens (the header's title, a rail row's ⋯): Pin, Rename, Add to matter,
 * Share, Archive, Delete (asks first, red, last). A chat shared with the member: Pin and Archive only. In the rail's
 * Archived list (`archivedList`): Unarchive and Delete only. Rename is the host's, in place
 * (`onRename`). Every change refreshes the rail's list.
 */
export function ChatMenu({
  chat,
  trigger,
  align = "start",
  onRename,
  onChange,
  archivedList = false,
}: {
  chat: ChatMenuChat;
  /** In the rail's Archived list: Unarchive and Delete only. */
  archivedList?: boolean;
  /** The button that opens it (rendered as the menu's trigger). */
  trigger: React.ReactElement;
  align?: "start" | "end";
  onRename?: () => void;
  onChange?: (change: ChatMenuChange) => void;
}) {
  const shell = useContext(ShellContext);
  const [pane, setPane] = useState<Pane>(null);
  const refreshList = () => shell?.refreshRecent(`menu:${Date.now()}`);
  const fail = (message: string) => shell?.notify(message, { tone: "danger" });
  const archivedOnly = archivedList;

  async function mark(change: { pinned: boolean } | { archived: boolean }, done: string) {
    const r = await changeChat(chat.id, change);
    if (!r.ok) return fail(r.message);
    onChange?.("pinned" in change ? { kind: "pinned", value: change.pinned } : { kind: "archived", value: change.archived });
    shell?.notify(done);
    refreshList();
  }

  const archiveItem = (
    <DropdownMenu.Item
      className={menuItem}
      onSelect={() => void mark({ archived: !chat.archived }, chat.archived ? "Restored to your chats" : "Archived")}
    >
      {chat.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
      {chat.archived ? "Unarchive" : "Archive"}
    </DropdownMenu.Item>
  );

  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align={align} sideOffset={6} className={CHAT_MENU_SURFACE}>
            {chat.owned ? null : (
              <DropdownMenu.Label className={menuLabel}>
                Shared by {chat.sharedBy ?? "a colleague"}. Read only.
              </DropdownMenu.Label>
            )}
            {archivedOnly ? null : (
              <DropdownMenu.Item
                className={menuItem}
                onSelect={() => void mark({ pinned: !chat.pinned }, chat.pinned ? "Unpinned" : "Pinned")}
              >
                {chat.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                {chat.pinned ? "Unpin" : "Pin"}
              </DropdownMenu.Item>
            )}
            {chat.owned && !archivedOnly ? (
              <>
                {onRename ? (
                  <DropdownMenu.Item className={menuItem} onSelect={onRename}>
                    <Pencil aria-hidden />
                    Rename
                  </DropdownMenu.Item>
                ) : null}
                <DropdownMenu.Item className={menuItem} disabled={chat.matter !== null || Boolean(chat.client)} onSelect={() => setPane("matter")}>
                  <Briefcase aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    {chat.matter ? `On ${chat.matter.name}` : chat.client ? `On ${chat.client.name}` : "Add to matter"}
                  </span>
                </DropdownMenu.Item>
                {chat.client ? null : (
                  <DropdownMenu.Item className={menuItem} onSelect={() => setPane("share")}>
                    <Users aria-hidden />
                    Share
                  </DropdownMenu.Item>
                )}
              </>
            ) : null}
            {archiveItem}
            {chat.owned ? (
              <>
                <DropdownMenu.Separator className={menuSeparator} />
                <DropdownMenu.Item className={menuItemDanger} onSelect={() => setPane("delete")}>
                  <Trash2 aria-hidden />
                  Delete
                </DropdownMenu.Item>
              </>
            ) : null}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {pane === "matter" ? (
        <MatterDialog
          chatId={chat.id}
          onClose={() => setPane(null)}
          onFiled={(name) => {
            setPane(null);
            shell?.notify(`Added to ${name}`);
            refreshList();
            onChange?.({ kind: "matter" });
          }}
        />
      ) : null}
      {pane === "share" ? <ShareDialog chatId={chat.id} onClose={() => setPane(null)} /> : null}
      {pane === "delete" ? (
        <Dialog
          open
          onOpenChange={(open) => (open ? null : setPane(null))}
          title="Delete this chat?"
          description="Its questions and answers are deleted for good, for anyone it's shared with too."
          footer={
            <>
              <Button variant="secondary" onClick={() => setPane(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  const r = await send(`/api/chats/${encodeURIComponent(chat.id)}`, "DELETE");
                  if (!r.ok) return fail(r.message);
                  setPane(null);
                  shell?.notify("Chat deleted");
                  refreshList();
                  onChange?.({ kind: "deleted" });
                }}
              >
                Delete
              </Button>
            </>
          }
        />
      ) : null}
    </>
  );
}

/** Renames a chat; false (and a notice) when it couldn't. A blank or unchanged name does nothing. */
export async function renameChat(id: string, next: string, before: string, notify?: (text: string, o?: { tone: "danger" }) => void): Promise<string | null> {
  const clean = next.replace(/\s+/g, " ").trim();
  if (!clean || clean === before) return null;
  const r = await changeChat(id, { title: clean });
  if (!r.ok) {
    notify?.(r.message, { tone: "danger" });
    return null;
  }
  return clean;
}

/**
 * A chat's header (Claude-style): its title with a chevron that opens the chat's menu (ChatMenu), and a Share
 * button at the right for the owner. Rename edits the title in place. A chat started beside an agreement has that
 * agreement before its title: it opens with the chat beside it. Deleted, it leads to `home`, where a new one starts.
 */
export function ChatBar({ chat, agreement = null, home = HOME_PATH }: { chat: ChatMenuChat; agreement?: { id: string; title: string } | null; home?: string }) {
  const router = useRouter();
  const shell = useContext(ShellContext);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(chat.title);
  const [pinned, setPinned] = useState(chat.pinned);
  const [archived, setArchived] = useState(chat.archived);
  const [sharing, setSharing] = useState(false);
  // A new title from the server (after a refresh) replaces the one shown.
  const [given, setGiven] = useState(chat.title);
  if (given !== chat.title) {
    setGiven(chat.title);
    setTitle(chat.title);
  }

  async function rename(next: string) {
    setRenaming(false);
    const before = title;
    setTitle(next.replace(/\s+/g, " ").trim() || before);
    const saved = await renameChat(chat.id, next, before, shell?.notify);
    if (saved === null) return setTitle(before);
    shell?.refreshRecent(`menu:${Date.now()}`);
    router.refresh();
  }

  return (
    <>
      <TopBarCrumbs>
        {agreement ? (
          <>
            <li className="min-w-0 shrink">
              <Link
                href={`/agreements/${agreement.id}?ai=1`}
                className={clsx("flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink", FOCUS)}
              >
                <ProductLogo product="agreements" size={16} />
                <span className="truncate">{agreement.title}</span>
              </Link>
            </li>
            <li aria-hidden className="text-muted">
              /
            </li>
          </>
        ) : null}
        <li aria-current="page" className="flex min-w-0 items-center">
          {renaming ? (
            <RenameField initial={title} onDone={rename} onCancel={() => setRenaming(false)} />
          ) : (
            <ChatMenu
              chat={{ ...chat, title, pinned, archived }}
              onRename={() => setRenaming(true)}
              onChange={(c) => {
                if (c.kind === "pinned") setPinned(c.value);
                else if (c.kind === "archived") setArchived(c.value);
                else if (c.kind === "matter") router.refresh();
                else router.push(home);
              }}
              trigger={
                <button
                  type="button"
                  aria-label={`${title}: chat options`}
                  className={clsx(
                    "flex h-7 min-w-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-ink transition-colors duration-[120ms] ease-out hover:bg-surface data-[state=open]:bg-surface motion-reduce:transition-none",
                    FOCUS,
                  )}
                >
                  <span className="min-w-0 truncate">{title}</span>
                  {archived ? <span className="shrink-0 text-xs font-normal text-muted">Archived</span> : null}
                  <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
                </button>
              }
            />
          )}
        </li>
      </TopBarCrumbs>
      {chat.owned && !chat.client ? (
        <TopBarActions>
          <Button variant="secondary" size="sm" className={clsx("order-first", FOCUS)} onClick={() => setSharing(true)}>
            <Users aria-hidden />
            Share
          </Button>
        </TopBarActions>
      ) : null}
      {sharing ? <ShareDialog chatId={chat.id} onClose={() => setSharing(false)} /> : null}
    </>
  );
}

export function RenameField({
  initial,
  onDone,
  onCancel,
  className,
}: {
  initial: string;
  onDone: (title: string) => void;
  onCancel: () => void;
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <input
      aria-label="Chat name"
      autoFocus
      value={value}
      maxLength={80}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onDone(value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      onBlur={() => onDone(value)}
      className={clsx(
        "h-7 rounded-md border border-line-strong bg-paper px-2 text-sm font-medium text-ink outline-none focus:border-cta",
        className ?? "w-[min(28rem,60vw)]",
      )}
    />
  );
}


interface FoundMatter {
  id: string;
  name: string;
  clientName?: string | null;
}

/** Add to matter: find a matter the member can see (the search answers only those) and file the chat on it. */
function MatterDialog({
  chatId,
  onClose,
  onFiled,
}: {
  chatId: string;
  onClose: () => void;
  onFiled: (name: string) => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FoundMatter[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const query = q.trim();
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/crm/matters/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: query }),
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : { matters: [] }))
        .then((body: { matters?: FoundMatter[] }) => setFound(body.matters ?? []))
        .catch(() => undefined);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="Add to matter"
      description="The matter's access then applies: only people who can see the matter see this chat."
    >
      <Input aria-label="Find a matter" placeholder="Find a matter" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul aria-label="Matters" className="mt-2 flex max-h-64 flex-col gap-px overflow-y-auto">
        {(q.trim() ? found : []).map((m) => (
          <li key={m.id}>
            <button
              type="button"
              className={clsx(
                "flex w-full flex-col rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-[120ms] hover:bg-surface motion-reduce:transition-none",
                FOCUS,
              )}
              onClick={async () => {
                const r = await changeChat(chatId, { matterId: m.id });
                if (!r.ok) return setError(r.message);
                onFiled(m.name);
              }}
            >
              <span className="font-medium text-ink">{m.name}</span>
              {m.clientName ? <span className="text-xs text-muted">{m.clientName}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {q.trim() && found.length === 0 ? <p className="mt-2 text-sm text-muted">No matters found</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}

interface Person {
  id: string;
  name: string;
  email: string;
}

/**
 * Share with people at the firm, signed in: named members or everyone. Never a public link. The matter's access
 * still applies, so someone who can't see the matter won't see the chat.
 */
export function ShareDialog({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const shell = useContext(ShellContext);
  const [loaded, setLoaded] = useState<{ people: Person[]; viewOnly?: true } | null>(null);
  const [firm, setFirm] = useState(false);
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/chats/${encodeURIComponent(chatId)}/shares`, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const body = (await res.json()) as { firm: boolean; members: string[]; people: Person[]; viewOnly?: true };
        setFirm(body.firm);
        // Only people still at the firm: a share to someone since removed is dropped on the next save.
        const present = new Set(body.people.map((p) => p.id));
        setMembers(new Set(body.members.filter((id) => present.has(id))));
        setLoaded({ people: body.people, viewOnly: body.viewOnly });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Sharing couldn't be read. Try again.");
      });
    return () => controller.abort();
  }, [chatId]);

  const shared = firm || members.size > 0;
  async function save(next = { firm, members: [...members] }) {
    setSaving(true);
    const r = await send(`/api/chats/${encodeURIComponent(chatId)}/shares`, "PUT", next);
    setSaving(false);
    if (!r.ok) return setError(r.message);
    shell?.notify(next.firm || next.members.length > 0 ? "Sharing saved" : "No longer shared");
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="Share chat"
      description="People at your firm, signed in, can read it. Only you can change it. Anyone who can't see its matter won't see it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {loaded?.viewOnly ? "Close" : "Cancel"}
          </Button>
          {!loaded?.viewOnly ? (
            <Button variant="primary" disabled={!loaded || saving} onClick={() => void save()}>
              Save
            </Button>
          ) : shared ? (
            <Button variant="primary" disabled={saving} onClick={() => void save({ firm: false, members: [] })}>
              Stop sharing
            </Button>
          ) : null}
        </>
      }
    >
      {loaded?.viewOnly ? (
        <p className="text-sm text-ink-2">
          {SHARE_VIEW_ONLY_COPY}
          {shared ? " This one was shared before that, and you can stop sharing it." : ""}
        </p>
      ) : loaded ? (
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-2.5 rounded-md px-1 py-1.5 text-sm">
            <Checkbox checked={firm} onCheckedChange={(v) => setFirm(v === true)} />
            <span className="font-medium">Everyone at the firm</span>
          </label>
          <p className="px-1 pt-2 pb-1 text-xs font-medium text-muted">Or choose people</p>
          <ul aria-label="People" className="flex max-h-60 flex-col overflow-y-auto">
            {loaded.people.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-2.5 rounded-md px-1 py-1.5 text-sm">
                  <Checkbox
                    checked={firm || members.has(p.id)}
                    disabled={firm}
                    onCheckedChange={(v) =>
                      setMembers((prev) => {
                        const next = new Set(prev);
                        if (v === true) next.add(p.id);
                        else next.delete(p.id);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className="truncate text-xs text-muted">{p.email}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : error ? null : (
        <p className="text-sm text-muted">Loading people</p>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
