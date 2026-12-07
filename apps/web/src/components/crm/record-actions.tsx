"use client";

import { yearDate } from "@specter/core";
import { clsx } from "clsx";
import { Check, ChevronDown, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { saveProperty } from "@/app/(app)/clients/property-actions";
import { deleteRecord, restoreRecord, setFollowing, type Done } from "@/app/(app)/clients/record-actions";
import type { ClientDetail } from "@/server/crm/client-record";
import type { RecordRef } from "@/server/crm/timeline";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, floating, menuItem, menuItemDanger, menuSeparator } from "../ui";
import { useClientListHref } from "./list-memory";
import { STATUS_WORD } from "./record-parts";

/*
 * A client's Actions, at the top of its record as in HubSpot: Follow, Copy link and Delete. Delete
 * goes back to the list with Undo, and the client can be restored for 90 days. A client the firm
 * has represented is kept for conflict checks, so instead of deleting it the dialog offers to mark
 * it as a former client.
 */

const OFFLINE = "Couldn't reach Specter. Check your connection and try again.";

type Kept = { reason: "has_matters" | "is_party"; count?: number };

const matters = (n: number) => `${n} ${n === 1 ? "matter" : "matters"}`;

export function ClientActionsMenu({
  client,
  following,
  matterCount,
  onChanged,
}: {
  client: ClientDetail;
  /** Whether the person reading follows the client, as last read. */
  following: boolean;
  /** The client's matters: with any, it's kept, and Delete says so without asking the server. */
  matterCount: number;
  onChanged: () => void;
}) {
  const router = useRouter();
  const listHref = useClientListHref();
  const { notify } = useShell();
  const trigger = useRef<HTMLButtonElement>(null);
  /** A dialog opens or the page goes: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);
  const target: RecordRef = { object: "client", id: client.id };

  // Following shows at once; a fresh read of the record is the truth.
  const [on, setOn] = useState(following);
  const [read, setRead] = useState(following);
  if (following !== read) {
    setRead(following);
    setOn(following);
  }
  const [kept, setKept] = useState<Kept | null>(null);

  const follow = async (next: boolean) => {
    setOn(next);
    let result: Done;
    try {
      result = await setFollowing(target, next);
    } catch {
      result = { ok: false, message: OFFLINE };
    }
    if (!result.ok) {
      setOn(!next);
      notify(result.message, { tone: "danger" });
      return;
    }
    notify(next ? `Following ${client.name}` : `Stopped following ${client.name}`);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(`/clients/${client.id}`, window.location.origin).toString());
      notify("Link copied");
    } catch {
      notify("Couldn't copy the link. Copy it from the address bar.", { tone: "danger" });
    }
  };

  const remove = async () => {
    // With matters, it's kept: say so at once.
    if (matterCount > 0) return setKept({ reason: "has_matters", count: matterCount });
    let result: Awaited<ReturnType<typeof deleteRecord>>;
    try {
      result = await deleteRecord(target);
    } catch {
      notify(OFFLINE, { tone: "danger" });
      trigger.current?.focus();
      return;
    }
    if (!result.ok) {
      if (result.reason !== "failed") return setKept({ reason: result.reason, count: result.count });
      notify(`Couldn't delete ${client.name}. Try again.`, { tone: "danger" });
      trigger.current?.focus();
      return;
    }
    const name = result.name;
    notify(`${name} deleted`, {
      undo: {
        run: async () => {
          const back = await restoreRecord(target).catch(() => null);
          if (!back?.ok) return false;
          router.refresh();
          return true;
        },
        done: `${name} restored`,
      },
    });
    router.push(listHref);
  };

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button ref={trigger} size="sm" variant="ghost" className="-mr-2 gap-1 text-ink-2 data-[state=open]:bg-surface">
            Actions
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            collisionPadding={8}
            className={clsx(floating, "min-w-44")}
            onCloseAutoFocus={(e) => {
              if (leaving.current) e.preventDefault();
              leaving.current = false;
            }}
          >
            <DropdownMenu.CheckboxItem checked={on} onCheckedChange={(next) => void follow(next)} className={clsx(menuItem, "relative pl-8")}>
              <span className="absolute left-2 flex size-4 items-center justify-center">
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-4 text-cta" />
                </DropdownMenu.ItemIndicator>
              </span>
              Follow
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.Item className={clsx(menuItem, "pl-8")} onSelect={() => void copyLink()}>
              Copy link
            </DropdownMenu.Item>
            <DropdownMenu.Separator className={menuSeparator} />
            <DropdownMenu.Item
              className={clsx(menuItemDanger, "pl-8")}
              onSelect={() => {
                leaving.current = true;
                void remove();
              }}
            >
              Delete
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <KeptDialog
        client={client}
        kept={kept}
        onClose={() => setKept(null)}
        onMarked={() => {
          setKept(null);
          onChanged();
        }}
        returnTo={trigger}
      />
    </>
  );
}

/**
 * Why a client can't be deleted. One the firm has represented can be marked as a former client
 * instead, which is what delete was usually reaching for.
 */
function KeptDialog({
  client,
  kept,
  onClose,
  onMarked,
  returnTo,
}: {
  client: ClientDetail;
  kept: Kept | null;
  onClose: () => void;
  onMarked: () => void;
  returnTo: React.RefObject<HTMLElement | null>;
}) {
  const { notify } = useShell();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  /** The main action, where the keyboard starts. */
  const main = useRef<HTMLButtonElement>(null);
  // Kept for its matters, and not a former client yet: that's the way out.
  const offer = kept?.reason === "has_matters" && client.status !== "former";

  const why =
    kept?.reason === "is_party"
      ? `It's a party on ${kept.count ? matters(kept.count) : "a matter"}. Specter keeps every party to a matter so conflict checks can find them.`
      : `It has ${kept?.count ? matters(kept.count) : "matters"}. Specter keeps every client the firm has represented so conflict checks can find them.${offer ? " Mark it as a former client instead." : ""}`;

  const close = () => {
    setFailed(null);
    onClose();
  };

  const markFormer = async () => {
    if (saving) return;
    setSaving(true);
    setFailed(null);
    try {
      const result = await saveProperty({ object: "client", id: client.id, property: "status", expected: client.status, value: "former" });
      if (result.ok || (result.reason === "changed" && result.value === "former")) {
        notify("Marked as a former client");
        onMarked();
      } else if (result.reason === "changed") {
        setFailed(`Someone just changed its status to ${STATUS_WORD[result.value as keyof typeof STATUS_WORD] ?? "something else"}. Close this to see it.`);
      } else {
        setFailed(result.message);
      }
    } catch {
      setFailed(OFFLINE);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={kept !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={`${client.name} can't be deleted`}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        main.current?.focus();
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        returnTo.current?.focus();
      }}
      footer={
        offer ? (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button ref={main} variant="primary" loading={saving} onClick={() => void markFormer()}>
              Mark as former
            </Button>
          </>
        ) : (
          <Button ref={main} variant="primary" onClick={close}>
            OK
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-2">{why}</p>
        {failed ? <Callout tone="danger">{failed}</Callout> : null}
      </div>
    </Dialog>
  );
}

/** Restores a deleted client or person, and says how it went. True when it's back. */
export function useRestore() {
  const { notify } = useShell();
  return async (target: RecordRef, name: string): Promise<boolean> => {
    let result: Awaited<ReturnType<typeof restoreRecord>>;
    try {
      result = await restoreRecord(target);
    } catch {
      notify(OFFLINE, { tone: "danger" });
      return false;
    }
    if (result.ok) {
      notify(`${name} restored`);
      return true;
    }
    notify(
      result.reason === "restore_expired" ? `${name} was deleted more than 90 days ago, so it can't be restored.` : `Couldn't restore ${name}. Try again.`,
      { tone: "danger" },
    );
    return false;
  };
}

/** Across the top of a deleted client's record: who deleted it, until when it can come back, and Restore. */
export function DeletedBanner({ client, now, timeZone, onRestored }: { client: ClientDetail; now: string; timeZone: string; onRestored: () => void }) {
  const restore = useRestore();
  const [restoring, setRestoring] = useState(false);
  const deleted = client.deleted;
  if (!deleted) return null;
  const today = new Date(now);
  const who = deleted.byName ? `${deleted.byName} deleted this client` : "This client was deleted";

  return (
    <section
      aria-label="Deleted client"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6"
    >
      <Trash2 aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <p className="min-w-0 flex-1 text-sm text-ink">
        {who} on {yearDate(new Date(deleted.at), today, timeZone)}. Restore it by {yearDate(new Date(deleted.restoreBy), today, timeZone)}. After that it&apos;s
        removed for good.
      </p>
      <Button
        size="sm"
        variant="primary"
        loading={restoring}
        onClick={async () => {
          if (restoring) return;
          setRestoring(true);
          const back = await restore({ object: "client", id: client.id }, client.name);
          setRestoring(false);
          if (back) onRestored();
        }}
      >
        Restore
      </Button>
    </section>
  );
}
