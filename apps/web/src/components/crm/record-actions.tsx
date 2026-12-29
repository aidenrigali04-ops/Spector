"use client";

import { yearDate, type ClientStatus } from "@spector/core";
import { clsx } from "clsx";
import { Check, ChevronDown, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { saveProperty } from "@/app/(paper)/(app)/clients/property-actions";
import { deleteRecord, restoreRecord, setFollowing, type Done } from "@/app/(paper)/(app)/clients/record-actions";
import { VIEW_ONLY } from "@/lib/view-only";
import type { DeletedState } from "@/server/crm/client-record";
import type { RecordRef } from "@/server/crm/timeline";
import { useShell } from "../shell/shell-context";
import { MergePicker, type Merged } from "./merge-sheet";
import { ExportMessagesDialog } from "../messages/export-dialog";
import { LegalHoldDialog } from "../messages/legal-hold";
import { Button, Callout, Dialog, floating, menuItem, menuItemDanger, menuSeparator } from "../ui";
import { useViewerOrNull } from "../viewer";
import { STATUS_WORD } from "./record-parts";

/*
 * A record's Actions, at the top of a client's or a person's record as in HubSpot: Follow, Copy
 * link and Delete. Delete leaves the record with Undo, and it can be restored for 90 days. A client
 * the firm has represented, and anyone who is a party on a matter, is kept for conflict checks: the
 * dialog says so, and for a client offers to mark it as a former client instead. A matter on legal hold is
 * kept until the hold is released. An owner or admin places and releases it here, and exports its messages.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

/** deleted: a client's matters are all deleted, restorable until deletedUntil (unset when none still is). */
export type Kept = { reason: "has_matters" | "is_party" | "on_hold"; count?: number; deleted?: boolean; deletedUntil?: string };

const matters = (n: number) => `${n} ${n === 1 ? "matter" : "matters"}`;

/** A record's own address. */
export const recordHref = (target: RecordRef) =>
  target.object === "client" ? `/clients/${target.id}` : target.object === "matter" ? `/matters/${target.id}` : `/clients/people/${target.id}`;

export function RecordActionsMenu({
  target,
  name,
  following,
  kept: known,
  leaveTo,
  former,
  deletable = true,
  merge,
  closing,
  onChanged,
}: {
  target: RecordRef;
  name: string;
  /** Whether the person reading follows the record, as last read. */
  following: boolean;
  /** Known to be kept (a client's own matters, the matters a person is a party on): Delete says so without asking the server. */
  kept: Kept | null;
  /** Where Delete goes: the list as it was left, or a person's client. */
  leaveTo: string;
  /** A client the dialog can mark as a former client instead of deleting. */
  former?: { id: string; status: ClientStatus };
  /** Whether Delete is offered: a matter's comes with its own rules. */
  deletable?: boolean;
  /** Offers Merge (a client or a person), in the firm's time zone. */
  merge?: { timeZone: string };
  /** Closing the matter, or opening it again: a page of its own. */
  closing?: { label: string; href: string };
  onChanged: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const trigger = useRef<HTMLButtonElement>(null);
  /** A dialog opens or the page goes: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);

  // Following shows at once; a fresh read of the record is the truth.
  const [on, setOn] = useState(following);
  const [read, setRead] = useState(following);
  if (following !== read) {
    setRead(following);
    setOn(following);
  }
  const [kept, setKept] = useState<Kept | null>(null);
  const [merging, setMerging] = useState(false);
  const [asking, setAsking] = useState<"hold" | "export" | null>(null);
  const role = useViewerOrNull()?.role;
  const keepsRecords = target.object === "matter" && (role === "owner" || role === "admin");
  const dialog = {
    matterId: target.id,
    onClose: () => setAsking(null),
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      trigger.current?.focus();
    },
  };

  // Merged into this record: it reads again. Merged away: to the record it went into.
  const merged = (done: Merged) => {
    setMerging(false);
    if (done.keptId === target.id) onChanged();
    else router.push(recordHref({ object: target.object, id: done.keptId }));
  };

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
    notify(next ? `Following ${name}` : `Stopped following ${name}`);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(recordHref(target), window.location.origin).toString());
      notify("Link copied");
    } catch {
      notify("Couldn't copy the link. Copy it from the address bar.", { tone: "danger" });
    }
  };

  const remove = async () => {
    // Kept for its matters: say so at once.
    if (known) return setKept(known);
    let result: Awaited<ReturnType<typeof deleteRecord>>;
    try {
      result = await deleteRecord(target);
    } catch {
      notify(OFFLINE, { tone: "danger" });
      trigger.current?.focus();
      return;
    }
    if (!result.ok) {
      if (result.reason !== "failed" && result.reason !== "view_only") return setKept({ reason: result.reason, count: result.count, deleted: result.deleted, deletedUntil: result.deletedUntil });
      notify(result.reason === "view_only" && target.object !== "person" ? VIEW_ONLY[target.object] : `Couldn't delete ${name}. Try again.`, { tone: "danger" });
      trigger.current?.focus();
      return;
    }
    const deleted = result.name;
    notify(`${deleted} deleted`, {
      undo: {
        run: async () => {
          const back = await restoreRecord(target).catch(() => null);
          if (!back?.ok) return false;
          router.refresh();
          return true;
        },
        done: `${deleted} restored`,
      },
    });
    router.push(leaveTo);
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
            {target.object === "client" || target.object === "matter" ? (
              <DropdownMenu.Item className={clsx(menuItem, "pl-8")} onSelect={() => router.push(`/messages/for/${target.object}/${target.id}`)}>
                Open channel
              </DropdownMenu.Item>
            ) : null}
            {keepsRecords
              ? (["hold", "export"] as const).map((what) => (
                  <DropdownMenu.Item
                    key={what}
                    className={clsx(menuItem, "pl-8")}
                    onSelect={() => {
                      leaving.current = true;
                      setAsking(what);
                    }}
                  >
                    {what === "hold" ? "Legal hold…" : "Export messages…"}
                  </DropdownMenu.Item>
                ))
              : null}
            {closing ? (
              <DropdownMenu.Item className={clsx(menuItem, "pl-8")} onSelect={() => router.push(closing.href)}>
                {closing.label}
              </DropdownMenu.Item>
            ) : null}
            {merge && target.object !== "matter" ? (
              <DropdownMenu.Item
                className={clsx(menuItem, "pl-8")}
                onSelect={() => {
                  leaving.current = true;
                  setMerging(true);
                }}
              >
                Merge…
              </DropdownMenu.Item>
            ) : null}
            {deletable ? (
              <>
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
              </>
            ) : null}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {merging && merge && target.object !== "matter" ? (
        <MergePicker object={target.object} id={target.id} name={name} timeZone={merge.timeZone} onClose={() => setMerging(false)} onMerged={merged} />
      ) : null}
      {asking === "hold" ? <LegalHoldDialog {...dialog} onChanged={onChanged} /> : asking === "export" ? <ExportMessagesDialog {...dialog} /> : null}
      <KeptDialog
        target={target}
        name={name}
        former={former}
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
 * Why a record can't be deleted. A client the firm has represented can be marked as a former client
 * instead, which is what delete was usually reaching for.
 */
function KeptDialog({
  target,
  name,
  former,
  kept,
  onClose,
  onMarked,
  returnTo,
}: {
  target: RecordRef;
  name: string;
  former?: { id: string; status: ClientStatus };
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
  const offer = kept?.reason === "has_matters" && former !== undefined && former.status !== "former";

  const on = kept?.count ? matters(kept.count) : "a matter";
  const keeps = `Spector keeps every client the firm has represented so conflict checks can find them.${offer ? " Mark it as a former client instead." : ""}`;
  // Its record lists no matters: say where they went, and until when the last of them can come back.
  const its = kept?.count === 1 ? "Its matter is" : `Its ${kept?.count ? matters(kept.count) : "matters"} are`;
  const why =
    kept?.reason === "on_hold" ? (
      "It’s on legal hold, which keeps it and its messages. An owner or admin can release the hold from its Actions menu."
    ) : kept?.reason === "is_party" ? (
      `${target.object === "person" ? `${name} is` : "It's"} a party on ${on}. Spector keeps every party to a matter so conflict checks can find them.`
    ) : kept?.deleted && kept.deletedUntil ? (
      <>
        {`${its} deleted, and can be restored from `}
        <Link href="/clients/deleted" className="rounded-sm font-medium text-cta-ink underline decoration-cta-line underline-offset-2 hover:decoration-current">
          Recently deleted
        </Link>
        {` until ${kept.deletedUntil}. ${keeps}`}
      </>
    ) : kept?.deleted ? (
      `${its} deleted. ${keeps}`
    ) : (
      `It has ${kept?.count ? matters(kept.count) : "matters"}. ${keeps}`
    );

  const close = () => {
    setFailed(null);
    onClose();
  };

  const markFormer = async () => {
    if (saving || !former) return;
    setSaving(true);
    setFailed(null);
    try {
      const result = await saveProperty({ object: "client", id: former.id, property: "status", expected: former.status, value: "former" });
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
      title={`${name} can't be deleted`}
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

/** Restores a deleted client, person or matter, and says how it went. True when it's back. */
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
    const why = {
      restore_expired: `${name} was deleted more than 90 days ago, so it can't be restored.`,
      name_taken: `Another client is called ${name} now. Rename that one, then restore this one.`,
      failed: `Couldn't restore ${name}. Try again.`,
    };
    notify(why[result.reason], { tone: "danger" });
    return false;
  };
}

/** Across the top of a deleted record: who deleted it, until when it can come back, and Restore. */
export function DeletedBanner({
  target,
  name,
  deleted,
  now,
  timeZone,
  onRestored,
}: {
  target: RecordRef;
  name: string;
  deleted: DeletedState;
  now: string;
  timeZone: string;
  onRestored: () => void;
}) {
  const restore = useRestore();
  const [restoring, setRestoring] = useState(false);
  const today = new Date(now);
  const noun = target.object;
  const who = deleted.byName ? `${deleted.byName} deleted this ${noun}` : `This ${noun} was deleted`;
  const on = yearDate(new Date(deleted.at), today, timeZone);
  const by = yearDate(new Date(deleted.restoreBy), today, timeZone);

  return (
    <section
      aria-label={`Deleted ${noun}`}
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6"
    >
      <Trash2 aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <p className="min-w-0 flex-1 text-sm text-ink">
        {deleted.mergedInto ? (
          <>
            {`${deleted.byName ? `${deleted.byName} merged this ${noun}` : `This ${noun} was merged`} into `}
            <Link
              href={recordHref({ object: target.object, id: deleted.mergedInto.id })}
              className="rounded-sm font-medium text-cta-ink underline decoration-cta-line underline-offset-2 hover:decoration-current"
            >
              {deleted.mergedInto.name}
            </Link>
            {` on ${on}. ${target.object === "person" ? "Restore them" : "Restore it"} by ${by}, without what moved.`}
          </>
        ) : target.object === "person" ? (
          `${who} on ${on}. Restore them by ${by}. After that they're removed for good.`
        ) : (
          `${who} on ${on}. Restore it by ${by}. After that it's removed for good.`
        )}
      </p>
      <Button
        size="sm"
        variant="primary"
        loading={restoring}
        onClick={async () => {
          if (restoring) return;
          setRestoring(true);
          const back = await restore(target, name);
          setRestoring(false);
          if (back) onRestored();
        }}
      >
        Restore
      </Button>
    </section>
  );
}
