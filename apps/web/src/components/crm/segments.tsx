"use client";

import { segmentKeepProblem, yearDate, type Condition, type EditableObject, type Segment } from "@spector/core";
import { clsx } from "clsx";
import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { createFilterSegment, createSegment, renameSegment, setSegmentDeleted } from "@/app/(paper)/(app)/clients/segment-actions";
import type { SegmentRow } from "@/server/crm/segments";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, Dialog, DialogClose, EmptyState, Field, floating, Input, menuItem, menuItemDanger, Select, Skeleton, TBody, TD, TH, THead, Table, Tip } from "../ui";
import type { KeepAsSegment } from "./filter-builder";
import { useClientListHref } from "./list-memory";

/*
 * Segments, as HubSpot's lists: the firm's lists of clients, people or matters, fixed or from
 * filters, each opening its index filtered by it. Its creator or an admin renames or deletes one
 * (with Undo); anyone in the firm makes them and adds to them.
 */

const RECORDS: Record<EditableObject, string> = { client: "Clients", person: "People", matter: "Matters" };
const KIND = { fixed: "Fixed", filter: "From filters" } as const;

export type SegmentListItem = SegmentRow & { href: string };

/** "Clients / Segments" in the top bar: back to the list as it was left. */
export function SegmentCrumbs() {
  const listHref = useClientListHref();
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href={listHref} className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
          <ProductLogo product="clients" size={16} />
          Clients
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        Segments
      </li>
    </TopBarCrumbs>
  );
}

export function SegmentsList({ segments, now, timeZone }: { segments: SegmentListItem[]; now: string; timeZone: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [renaming, setRenaming] = useState<SegmentListItem | null>(null);
  // A deleted one leaves at once; a fresh read of the list is the truth again.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [read, setRead] = useState(segments);
  if (segments !== read) {
    setRead(segments);
    setGone(new Set());
  }
  const shown = segments.filter((s) => !gone.has(s.id));
  const today = new Date(now);

  const remove = async (s: SegmentListItem) => {
    const done = await setSegmentDeleted({ id: s.id, deleted: true });
    if (!done.ok) {
      notify(done.message, { tone: "danger" });
      return;
    }
    setGone((all) => new Set(all).add(s.id));
    router.refresh();
    notify(`Deleted ${s.name}`, {
      undo: {
        run: async () => {
          const back = await setSegmentDeleted({ id: s.id, deleted: false });
          router.refresh();
          return back.ok ? true : back.message;
        },
        done: `Restored ${s.name}`,
      },
    });
  };

  if (!shown.length) {
    return (
      <EmptyState title="No segments yet" action={<CreateSegmentButton />}>
        Select records in Clients, People or Matters and choose Add to segment, or keep a list&apos;s filters with Save as segment in Advanced filters.
      </EmptyState>
    );
  }

  return (
    <div className="px-4 pt-4 pb-10 md:px-6">
      <Table label="Segments" className="rounded-md border border-line">
        <THead>
          <tr>
            <TH>Name</TH>
            <TH>Records</TH>
            <TH>Kind</TH>
            <TH align="right">Members</TH>
            <TH>Created by</TH>
            <TH>Updated</TH>
            <TH align="right">
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {shown.map((s) => (
            <tr key={s.id}>
              <TD className="font-medium">
                <Link href={s.href} className="rounded-sm text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
                  {s.name}
                </Link>
              </TD>
              <TD className="text-ink-2">{RECORDS[s.object]}</TD>
              <TD className="whitespace-nowrap text-ink-2">{KIND[s.kind]}</TD>
              <TD align="right" className="text-ink-2 tabular-nums">
                {s.members === null ? <span className="text-muted">Couldn&apos;t count</span> : s.members.toLocaleString("en-US")}
              </TD>
              <TD className="whitespace-nowrap text-ink-2">{s.createdBy}</TD>
              <TD className="whitespace-nowrap text-ink-2 tabular-nums">{yearDate(new Date(s.updatedAt), today, timeZone)}</TD>
              <TD align="right" className="py-1.5">
                <SegmentMenu segment={s} onRename={() => setRenaming(s)} onDelete={() => void remove(s)} />
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      {renaming ? <RenameSegment segment={renaming} onClose={() => setRenaming(null)} /> : null}
    </div>
  );
}

function SegmentMenu({ segment, onRename, onDelete }: { segment: SegmentListItem; onRename: () => void; onDelete: () => void }) {
  const why = segment.canManage ? null : "Only its creator or an admin can change it";
  /** The row is going: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);
  return (
    <DropdownMenu.Root>
      <Tip label="Rename or delete" side="left">
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`More actions for ${segment.name}`}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-icon transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink data-[state=open]:bg-surface data-[state=open]:text-ink [&>svg]:size-4"
          >
            <MoreHorizontal aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tip>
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
          <DropdownMenu.Item className={menuItem} disabled={!segment.canManage} onSelect={onRename}>
            Rename
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={menuItemDanger}
            disabled={!segment.canManage}
            onSelect={() => {
              leaving.current = true;
              onDelete();
            }}
          >
            Delete
          </DropdownMenu.Item>
          {why ? <p className="max-w-56 px-2 pt-1 pb-1.5 text-xs text-muted">{why}</p> : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function RenameSegment({ segment, onClose }: { segment: SegmentListItem; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(segment.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const done = await renameSegment({ id: segment.id, object: segment.object, name });
    setBusy(false);
    if (!done.ok) return setError(done.message);
    router.refresh();
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="Rename segment"
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
            Rename
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name" error={error ?? undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} aria-invalid={ids.invalid || undefined} value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}

/** Create segment: an empty fixed segment, to fill from an index's bulk bar. */
export function CreateSegmentButton() {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [object, setObject] = useState<EditableObject>("client");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const made = await createSegment({ object, name });
    setBusy(false);
    if (!made.ok) return setError(made.message);
    setOpen(false);
    setName("");
    setError(null);
    router.refresh();
    notify(`Created ${made.name}`);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="primary">Create segment</Button>}
      title="Create segment"
      description="A fixed segment holds the records you add to it from Clients, People or Matters."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
            Create segment
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name" error={error ?? undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} aria-invalid={ids.invalid || undefined} value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Records">
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={object}
              options={(Object.keys(RECORDS) as EditableObject[]).map((o) => ({ value: o, label: RECORDS[o] }))}
              onValueChange={(v) => setObject(v as EditableObject)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Save as segment, for Advanced filters: keeps `params` (see clientSegmentParams) as a segment from
 * filters. "" means nothing narrows the list; null, that its filters don't fit in one segment. The
 * list's own chips and groups say which segments it names, and its search is said not to be kept.
 */
export function useSaveAsSegment(
  object: EditableObject,
  params: string | null,
  list: { conditions: readonly Condition[]; segments: readonly { id: string; kind: Segment["kind"] }[]; search: string },
): KeepAsSegment {
  const router = useRouter();
  const { notify } = useShell();
  const search = list.search.trim();
  return {
    why:
      params === ""
        ? "Add a filter first: a segment from filters keeps them."
        : params === null
          ? "Too many filters for one segment: it keeps up to 10 filters and 5 groups."
          : segmentKeepProblem(list.conditions, new Map(list.segments.map((s) => [s.id, s]))),
    note: search ? `The search for “${search}” isn't kept: a segment keeps the filters only.` : null,
    save: async (name) => {
      if (!params) return "These filters can't be kept as a segment.";
      const made = await createFilterSegment({ object, name, params });
      if (!made.ok) return made.message;
      router.refresh();
      notify(`Saved ${made.name} as a segment`);
      return null;
    },
  };
}

export function SegmentsSkeleton() {
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 md:px-6" aria-hidden>
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function SegmentsLoadError() {
  const router = useRouter();
  return (
    <EmptyState title="Couldn't load segments" action={<Button onClick={() => router.refresh()}>Try again</Button>}>
      The firm&apos;s segments didn&apos;t load. Try again in a moment.
    </EmptyState>
  );
}

