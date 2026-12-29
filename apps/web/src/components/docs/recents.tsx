"use client";

import { scrollWithin } from "@/lib/scroll-within";
import { docsHomeHref, RECENT_GROUP_LABEL, type DocsHomeQuery } from "@spector/core/docs";
import { clsx } from "clsx";
import { ArrowDownUp, Check, ChevronDown, LayoutGrid, List, Plus, Sparkles, Star, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useId, useRef, useState } from "react";
import { renameDocument, starDocument } from "@/app/(paper)/(app)/docs/actions";
import type { HomeDoc } from "@/server/docs/queries";
import { ProductLogo } from "../brand/logos";
import { pill } from "../crm/quick-filters";
import { useIndexState } from "../crm/record-index";
import { useShell } from "../shell/shell-context";
import { Button, EmptyState, floating, menuItem, menuLabel, Popover, Segmented } from "../ui";
import { ClientCombobox, type PickedClient } from "./client-combobox";
import { CreateFirstClient } from "./create-first-client";
import { DocRowMenu, RenameDialog, type RowAction } from "./doc-row-menu";
import { useDocsStart } from "./docs-home";
import {
  copyWithNotice,
  moveWithNotice,
  removeWithNotice,
  restoreUndo,
  starWithNotice,
  VIEW_ONLY_DOC,
} from "./file-calls";
import { FileUnderDialog } from "./file-under-dialog";
import { filingLabel, type DocFiling } from "./filing";
import { PageThumb } from "./page-thumb";

/*
 * Recent documents, as Google Docs' list: grouped by when I last opened each (Today, Yesterday,
 * Previous 7 days, Previous 30 days, Earlier), filtered by client, owner and my stars, sorted, as a
 * list or a grid. The address holds all of it. The list is one tab stop: the arrows move between documents,
 * Enter opens one, and Shift+F10 or the context-menu key opens its menu. A change made here shows at
 * once and the list reads itself again behind it.
 */

const OWNER_LABEL: Record<DocsHomeQuery["owner"], string> = {
  anyone: "Owned by anyone",
  me: "Owned by me",
  "not-me": "Not owned by me",
};
const SORT_LABEL: Record<DocsHomeQuery["sort"], string> = {
  opened: "Last opened by me",
  modified: "Last modified",
  title: "Title",
};

const IDLE =
  "border-line-strong bg-card text-ink-2 shadow-button hover:bg-surface data-[state=open]:bg-surface";
const ACTIVE =
  "border-cta-line bg-cta-soft text-cta-ink hover:bg-cta-soft-hover data-[state=open]:bg-cta-soft-hover";

const paramsOf = (q: DocsHomeQuery) => new URLSearchParams(docsHomeHref(q).split("?")[1] ?? "");

/** A change shown before the list is read again. */
type Patch = { removed?: true; title?: string; filing?: DocFiling; starred?: boolean };

export function Recents({
  docs,
  more,
  labels,
}: {
  docs: HomeDoc[];
  /** More documents match than the list shows. */
  more: boolean;
  /** The names behind the client and matter in the address. */
  labels: { client: string | null; matter: string | null };
}) {
  const { query, navigate, pending } = useIndexState<DocsHomeQuery>();
  const start = useDocsStart();
  const router = useRouter();
  const { notify } = useShell();
  const heading = useId();
  const searching = query.q !== "";
  const filtered = Boolean(
    query.client || query.matter || query.owner !== "anyone" || query.starred,
  );
  // Nothing narrows the list but the stars: an empty one says how a document gets there.
  const onlyStarred =
    query.starred && !searching && !query.client && !query.matter && query.owner === "anyone";

  const update = (patch: Partial<DocsHomeQuery>) => {
    const next = { ...query, ...patch };
    navigate(next, paramsOf(next));
  };

  // A client just picked is named at once, before the server says its name.
  const [pickedName, setPickedName] = useState<{ id: string; name: string } | null>(null);
  const clientLabel =
    labels.client ?? (pickedName && pickedName.id === query.client ? pickedName.name : null);

  // Changes made here, until the list is read again.
  const [patches, setPatches] = useState<ReadonlyMap<string, Patch>>(new Map());
  const [served, setServed] = useState(docs);
  if (docs !== served) {
    setServed(docs);
    setPatches(new Map());
  }
  const patch = (id: string, p: Patch) =>
    setPatches((all) => new Map(all).set(id, { ...all.get(id), ...p }));
  const unpatch = (id: string) =>
    setPatches((all) => {
      const next = new Map(all);
      next.delete(id);
      return next;
    });
  const shown = docs.flatMap((d) => {
    const p = patches.get(d.id);
    if (!p) return [d];
    const starred = p.starred ?? d.starred;
    if (p.removed || (query.starred && !starred)) return [];
    return [{ ...d, title: p.title ?? d.title, filing: p.filing ?? d.filing, starred }];
  });

  // The keyboard's place in the list, and the document whose menu is open.
  const [activeId, setActiveId] = useState<string | null>(null);
  const current = shown.some((d) => d.id === activeId) ? activeId : (shown[0]?.id ?? null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const chosen = useRef<{ action: RowAction; doc: HomeDoc } | null>(null);
  // A dialog keeps its document while it closes, so the keyboard can go back to that row.
  const [renaming, setRenaming] = useState<{ doc: HomeDoc; open: boolean } | null>(null);
  const [moving, setMoving] = useState<{ doc: HomeDoc; open: boolean } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const focusDoc = (id: string | null | undefined) => {
    if (!id) return;
    setActiveId(id);
    requestAnimationFrame(() => {
      const link = list.current?.querySelector<HTMLElement>(`[data-doc-link="${id}"]`);
      link?.focus({ preventScroll: true });
      scrollWithin(link?.closest<HTMLElement>("[data-doc]"), { block: "nearest" });
    });
  };

  const openMenu = (id: string) => {
    setActiveId(id);
    setMenuFor(id);
  };

  /** The next document, or the one before: where the keyboard goes when this one leaves the list. */
  const beside = (id: string) => {
    const ids = shown.map((d) => d.id);
    const at = ids.indexOf(id);
    return ids[at + 1] ?? ids[at - 1] ?? null;
  };

  const star = async (doc: HomeDoc) => {
    const on = !doc.starred;
    // Among the starred ones, a document without its star is gone from the list: Undo brings it back.
    const leaves = query.starred && !on;
    focusDoc(leaves ? beside(doc.id) : doc.id);
    patch(doc.id, { starred: on });
    if (!(await starWithNotice(doc.id, on, notify))) {
      patch(doc.id, { starred: !on });
      return;
    }
    if (leaves)
      notify("Star removed", {
        undo: {
          done: "Star put back",
          run: async () => {
            const back = await starDocument(doc.id, true).catch(() => ({ error: "failed" as const }));
            if (!("ok" in back)) return false;
            patch(doc.id, { starred: true });
            router.refresh();
            return true;
          },
        },
      });
    router.refresh();
  };

  const remove = async (doc: HomeDoc) => {
    const next = beside(doc.id);
    patch(doc.id, { removed: true });
    focusDoc(next);
    if (!(await removeWithNotice(doc.id, notify))) {
      unpatch(doc.id);
      return;
    }
    notify("Document removed", {
      undo: restoreUndo(doc.id, () => {
        unpatch(doc.id);
        router.refresh();
      }),
    });
    router.refresh();
  };

  const copy = async (doc: HomeDoc) => {
    if (await copyWithNotice(doc.id, notify)) router.refresh();
  };

  const rename = async (doc: HomeDoc, title: string) => {
    let result: Awaited<ReturnType<typeof renameDocument>>;
    try {
      result = await renameDocument(doc.id, title);
    } catch {
      result = { error: "failed" };
    }
    if ("error" in result) {
      notify(
        result.error === "missing"
          ? "This document was removed, so it can't be renamed."
          : result.error === "view_only"
            ? VIEW_ONLY_DOC
          : "Couldn't rename the document. Try again.",
        { tone: "danger" },
      );
      return false;
    }
    patch(doc.id, { title: result.title });
    notify("Document renamed");
    router.refresh();
    return true;
  };

  const move = async (doc: HomeDoc, filing: DocFiling) => {
    const moved = await moveWithNotice(doc.id, doc.filing, filing, notify);
    if (moved === "moved") {
      patch(doc.id, { filing });
      router.refresh();
    }
    return moved !== "failed";
  };

  // The menu has closed: Rename and Move open their dialogs; everything else goes back to the row.
  const afterMenu = (doc: HomeDoc) => (e: Event) => {
    e.preventDefault();
    const pick = chosen.current;
    chosen.current = null;
    if (pick?.action === "rename") return setRenaming({ doc: pick.doc, open: true });
    if (pick?.action === "move") return setMoving({ doc: pick.doc, open: true });
    if (pick?.action === "remove") return void remove(pick.doc);
    if (pick?.action === "star") return void star(pick.doc);
    focusDoc(doc.id);
    if (pick?.action === "copy") void copy(pick.doc);
  };

  const backToRow = (e: Event, doc: HomeDoc | null | undefined) => {
    e.preventDefault();
    if (doc) focusDoc(doc.id);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>("[data-doc-link]");
    if (!link || !list.current?.contains(link)) return;
    const id = link.dataset.docLink!;
    if (
      (e.key === "F10" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) ||
      e.key === "ContextMenu"
    ) {
      e.preventDefault();
      openMenu(id);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const ids = shown.map((d) => d.id);
    const i = ids.indexOf(id);
    const grid = query.layout === "grid";
    let to: string | undefined;
    if (e.key === "Home") to = ids[0];
    else if (e.key === "End") to = ids.at(-1);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp")
      to = grid
        ? verticalNeighbour(list.current, id, e.key === "ArrowDown")
        : ids[i + (e.key === "ArrowDown" ? 1 : -1)];
    else if (grid && (e.key === "ArrowRight" || e.key === "ArrowLeft"))
      to = ids[i + (e.key === "ArrowRight" ? 1 : -1)];
    else return;
    e.preventDefault();
    if (to) focusDoc(to);
  };

  const rows = {
    shown,
    current,
    menuFor,
    setActive: setActiveId,
    openMenu,
    setMenuFor,
    choose: (doc: HomeDoc) => (action: RowAction) => {
      chosen.current = { action, doc };
    },
    afterMenu,
    // Sorted by title, each document shows when it was last changed: there's no "opened" order to follow.
    timeHeader: query.sort === "opened" ? "Last opened by me" : "Last modified",
    sort: query.sort,
  };

  let body: React.ReactNode;
  if (!shown.length) {
    body =
      onlyStarred ? (
        <EmptyState
          title="No starred documents"
          action={<Button onClick={() => update({ starred: false })}>Show all documents</Button>}
        >
          Star a document from its menu here, or beside its title once it&apos;s open. Only you see your stars.
        </EmptyState>
      ) : searching || filtered ? (
        <EmptyState
          title="No documents match"
          action={
            <Button
              onClick={() =>
                update({ q: "", client: null, matter: null, owner: "anyone", starred: false })
              }
            >
              {searching ? "Clear search" : "Clear filters"}
            </Button>
          }
        >
          {searching
            ? "No document's title, text, client or matter has those words."
            : "Nothing filed here matches these filters."}
        </EmptyState>
      ) : (
        <EmptyState
          title="No documents yet"
          action={
            <>
              {/* No client yet: adding one comes first, then the document is filed under it. */}
              {start.noClients ? <CreateFirstClient onCreated={start.clientCreated} /> : null}
              <Button variant={start.noClients ? "secondary" : "primary"} onClick={start.blank}>
                <Plus aria-hidden />
                Blank document
              </Button>
              <Button onClick={start.draft}>
                <Sparkles aria-hidden />
                Draft with AI
              </Button>
            </>
          }
        >
          {start.noClients
            ? "Every document is filed under a client. Add your first client to start."
            : "Start with a blank page or one of the templates above. Every document is filed under a client."}
        </EmptyState>
      );
  } else {
    body = query.layout === "grid" ? <DocGrid {...rows} /> : <DocTable {...rows} />;
  }

  return (
    <section
      aria-labelledby={heading}
      className="@container/recents mx-auto w-full max-w-[1100px] px-4 pb-14 md:px-6"
    >
      <div className="flex flex-wrap items-center gap-2 pt-5 pb-3">
        <h2 id={heading} className="mr-auto text-[15px] font-medium text-ink">
          {searching ? "Search results" : query.starred ? "Starred documents" : "Recent documents"}
        </h2>
        <div
          role="group"
          aria-label="Filter and sort"
          className="flex flex-wrap items-center gap-2"
        >
          <ClientFilter
            clientId={query.client}
            label={clientLabel}
            onChange={(client) => {
              if (client) setPickedName(client);
              update({ client: client?.id ?? null });
            }}
          />
          {query.matter ? (
            <span className={clsx(pill, ACTIVE, "pr-1")}>
              <span className="truncate">Matter: {labels.matter ?? "a matter"}</span>
              <button
                type="button"
                aria-label="Clear the matter filter"
                onClick={() => update({ matter: null })}
                className="inline-flex size-6 items-center justify-center rounded-sm hover:bg-cta-soft-hover"
              >
                <X aria-hidden className="size-3.5" />
              </button>
            </span>
          ) : null}
          <ChoiceMenu
            label="Owned by"
            text={OWNER_LABEL[query.owner]}
            active={query.owner !== "anyone"}
            value={query.owner}
            options={(Object.keys(OWNER_LABEL) as DocsHomeQuery["owner"][]).map((v) => ({
              value: v,
              label: OWNER_LABEL[v],
            }))}
            onChange={(owner) => update({ owner })}
          />
          <button
            type="button"
            aria-pressed={query.starred}
            onClick={() => update({ starred: !query.starred })}
            className={clsx(pill, query.starred ? ACTIVE : IDLE)}
          >
            <Star aria-hidden className={clsx(query.starred && "fill-current")} />
            Starred
          </button>
          <ChoiceMenu
            label="Sort"
            text={SORT_LABEL[query.sort]}
            ariaLabel={`Sort: ${SORT_LABEL[query.sort]}`}
            icon={<ArrowDownUp aria-hidden />}
            value={query.sort}
            options={(Object.keys(SORT_LABEL) as DocsHomeQuery["sort"][]).map((v) => ({
              value: v,
              label: SORT_LABEL[v],
            }))}
            onChange={(sort) => update({ sort })}
          />
          <Segmented
            aria-label="Layout"
            value={query.layout}
            onValueChange={(layout) => update({ layout })}
            options={[
              {
                value: "list",
                label: (
                  <>
                    <List aria-hidden />
                    <span className="sr-only">List</span>
                  </>
                ),
              },
              {
                value: "grid",
                label: (
                  <>
                    <LayoutGrid aria-hidden />
                    <span className="sr-only">Grid</span>
                  </>
                ),
              },
            ]}
          />
        </div>
      </div>
      <div
        ref={list}
        onKeyDown={onKeyDown}
        aria-busy={pending || undefined}
        className={clsx("transition-opacity duration-[var(--dur-slow)]", pending && "opacity-55")}
      >
        {body}
      </div>
      {more ? (
        <p className="mt-4 text-sm text-muted">
          {query.sort === "title"
            ? `Showing the first ${shown.length} by title.`
            : `Showing the ${shown.length} most recent.`}{" "}
          Search or filter to find the rest.
        </p>
      ) : null}

      <RenameDialog
        doc={renaming?.doc ?? null}
        open={renaming?.open ?? false}
        onOpenChange={(open) => setRenaming((r) => r && { ...r, open })}
        onRename={(title) => (renaming ? rename(renaming.doc, title) : Promise.resolve(false))}
        onCloseAutoFocus={(e) => backToRow(e, renaming?.doc)}
      />
      {/* Move: File it under, starting from where the document is filed now. */}
      <FileUnderDialog
        open={moving?.open ?? false}
        onOpenChange={(open) => setMoving((m) => m && { ...m, open })}
        title="Move document"
        description={moving ? `Pick where "${moving.doc.title}" is filed.` : undefined}
        confirmLabel="Move"
        defaultFiling={
          moving
            ? {
                clientId: moving.doc.filing.client.id,
                clientName: moving.doc.filing.client.name,
                matterId: moving.doc.filing.matter?.id ?? null,
              }
            : undefined
        }
        onPick={(filing) => (moving ? move(moving.doc, filing) : Promise.resolve(false))}
        onCloseAutoFocus={(e) => backToRow(e, moving?.doc)}
      />
    </section>
  );
}

interface RowsProps {
  shown: HomeDoc[];
  current: string | null;
  menuFor: string | null;
  setActive: (id: string) => void;
  openMenu: (id: string) => void;
  setMenuFor: (id: string | null) => void;
  choose: (doc: HomeDoc) => (action: RowAction) => void;
  afterMenu: (doc: HomeDoc) => (e: Event) => void;
  timeHeader: string;
  sort: DocsHomeQuery["sort"];
}

/** The documents in their groups, in order; one group with no name when the list isn't grouped. */
function groupsOf(docs: HomeDoc[]): { key: string; label: string | null; docs: HomeDoc[] }[] {
  const groups: { key: string; label: string | null; docs: HomeDoc[] }[] = [];
  for (const doc of docs) {
    const key = doc.group ?? "all";
    const last = groups.at(-1);
    if (last && last.key === key) last.docs.push(doc);
    else groups.push({ key, label: doc.group ? RECENT_GROUP_LABEL[doc.group] : null, docs: [doc] });
  }
  return groups;
}

/**
 * When a document was opened or changed. In the list its column says which; a card says it in words.
 * A document I never opened says Modified either way, since that's the time it goes by.
 */
function When({ doc, verb }: { doc: HomeDoc; verb?: "Opened" | "Modified" }) {
  const word = doc.modifiedInstead ? "Modified" : verb;
  return (
    <time dateTime={doc.at} title={doc.exact}>
      {word ? `${word} ${doc.when}` : doc.when}
    </time>
  );
}

/** Opens the document on a click anywhere in its row, as Google Docs does; ⌘-click opens a new tab. */
function useRowClick() {
  const router = useRouter();
  return (doc: HomeDoc) => (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target) || target.closest("a, button")) return;
    const href = `/docs/${doc.id}`;
    if (e.metaKey || e.ctrlKey) window.open(href, "_blank", "noopener");
    else router.push(href);
  };
}

const CELL = "h-12 border-b border-line px-3 text-sm whitespace-nowrap";
const HEAD = "h-9 border-b border-line px-3 text-left text-xs font-medium text-muted";

function DocTable({
  shown,
  current,
  menuFor,
  setActive,
  openMenu,
  setMenuFor,
  choose,
  afterMenu,
  timeHeader,
}: RowsProps) {
  const rowClick = useRowClick();
  return (
    <table aria-label="Documents" className="w-full table-fixed border-separate border-spacing-0">
      <thead>
        <tr>
          <th scope="col" className={clsx(HEAD, "pl-3")}>
            Name
          </th>
          <th scope="col" className={clsx(HEAD, "hidden w-[220px] @[600px]/recents:table-cell")}>
            Filed under
          </th>
          <th scope="col" className={clsx(HEAD, "hidden w-[140px] @[760px]/recents:table-cell")}>
            Owner
          </th>
          <th scope="col" className={clsx(HEAD, "w-[150px]")}>
            {timeHeader}
          </th>
          <th scope="col" className={clsx(HEAD, "w-12")}>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      {groupsOf(shown).map((group) => (
        <tbody key={group.key}>
          {group.label ? (
            <tr>
              <th scope="rowgroup" colSpan={5} className="px-3 pt-5 pb-2 text-left">
                <h3 className="text-sm font-medium text-ink">{group.label}</h3>
              </th>
            </tr>
          ) : null}
          {group.docs.map((doc) => (
            <tr
              key={doc.id}
              data-doc={doc.id}
              onClick={rowClick(doc)}
              onContextMenu={(e) => {
                if (!e.currentTarget.contains(e.target as Node)) return;
                e.preventDefault();
                openMenu(doc.id);
              }}
              className={clsx(
                "group/row cursor-pointer transition-colors duration-[var(--dur-fast)] hover:bg-surface has-[[data-doc-link]:focus-visible]:bg-cta-soft",
                menuFor === doc.id && "bg-surface",
              )}
            >
              <td data-col="title" className={clsx(CELL, "pl-3", doc.snippet && "h-auto py-2.5")}>
                <div className="flex min-w-0 items-center gap-3">
                  <ProductLogo product="docs" size={20} className="shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <DocLink
                        doc={doc}
                        active={doc.id === current}
                        onFocus={() => setActive(doc.id)}
                      />
                      {doc.starred ? <StarMark /> : null}
                    </div>
                    {doc.snippet ? (
                      <p className="mt-0.5 line-clamp-2 text-xs whitespace-normal text-muted">
                        {doc.snippet}
                      </p>
                    ) : null}
                  </div>
                </div>
              </td>
              <td
                data-col="filed"
                className={clsx(
                  CELL,
                  "hidden overflow-hidden text-ellipsis text-ink-2 @[600px]/recents:table-cell",
                )}
              >
                {filingLabel(doc.filing)}
              </td>
              <td
                data-col="owner"
                className={clsx(
                  CELL,
                  "hidden overflow-hidden text-ellipsis text-ink-2 @[760px]/recents:table-cell",
                )}
              >
                {doc.owner.me ? "me" : doc.owner.name}
              </td>
              <td
                data-col="time"
                className={clsx(CELL, "overflow-hidden text-ellipsis text-ink-2")}
              >
                <When doc={doc} />
              </td>
              <td className={clsx(CELL, "px-1 text-right")}>
                <DocRowMenu
                  doc={doc}
                  open={menuFor === doc.id}
                  onOpenChange={(open) => setMenuFor(open ? doc.id : null)}
                  onChoose={choose(doc)}
                  onCloseAutoFocus={afterMenu(doc)}
                  className={clsx(
                    menuFor !== doc.id &&
                      "opacity-0 group-hover/row:opacity-100 group-has-[[data-doc-link]:focus-visible]/row:opacity-100",
                  )}
                />
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function DocGrid({
  shown,
  current,
  menuFor,
  setActive,
  openMenu,
  setMenuFor,
  choose,
  afterMenu,
  sort,
}: RowsProps) {
  const rowClick = useRowClick();
  return (
    <div className="flex flex-col gap-2">
      {groupsOf(shown).map((group) => (
        <GridGroup key={group.key} label={group.label}>
          {group.docs.map((doc) => (
            <li
              key={doc.id}
              data-doc={doc.id}
              onClick={rowClick(doc)}
              onContextMenu={(e) => {
                if (!e.currentTarget.contains(e.target as Node)) return;
                e.preventDefault();
                openMenu(doc.id);
              }}
              className={clsx(
                "group/card relative flex cursor-pointer flex-col overflow-hidden rounded-md border border-line bg-paper transition-[border-color,box-shadow] duration-[var(--dur-fast)] hover:border-line-strong hover:shadow-raise has-[[data-doc-link]:focus-visible]:border-cta has-[[data-doc-link]:focus-visible]:shadow-focus",
                menuFor === doc.id && "border-line-strong shadow-raise",
              )}
            >
              <span aria-hidden className="block h-44 border-b border-line bg-desk px-5 pt-5">
                <PageThumb
                  lines={doc.preview ?? []}
                  className="rounded-t-xs shadow-raise ring-1 ring-line"
                />
              </span>
              <div className="flex flex-col px-3 pt-2.5 pb-2">
                <div data-col="title" className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <DocLink
                      doc={doc}
                      active={doc.id === current}
                      onFocus={() => setActive(doc.id)}
                      card
                    />
                    {doc.starred ? <StarMark /> : null}
                  </div>
                  {doc.snippet ? (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted">{doc.snippet}</p>
                  ) : null}
                </div>
                <p data-col="filed" className="mt-0.5 truncate text-xs text-ink-2">
                  {filingLabel(doc.filing)}
                </p>
                <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                  <ProductLogo product="docs" size={16} className="shrink-0" />
                  <span data-col="time" className="min-w-0 flex-1 truncate">
                    <When doc={doc} verb={sort === "opened" ? "Opened" : "Modified"} />
                  </span>
                  <span className="relative z-[1] -my-1 -mr-1.5 shrink-0">
                    <DocRowMenu
                      doc={doc}
                      open={menuFor === doc.id}
                      onOpenChange={(open) => setMenuFor(open ? doc.id : null)}
                      onChoose={choose(doc)}
                      onCloseAutoFocus={afterMenu(doc)}
                    />
                  </span>
                </div>
              </div>
            </li>
          ))}
        </GridGroup>
      ))}
    </div>
  );
}

function GridGroup({ label, children }: { label: string | null; children: React.ReactNode }) {
  const heading = useId();
  const cards = "grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-4";
  if (!label) {
    return (
      <ul aria-label="Documents" className={cards}>
        {children}
      </ul>
    );
  }
  return (
    <div>
      <h3 id={heading} className="px-0.5 pt-3 pb-2.5 text-sm font-medium text-ink">
        {label}
      </h3>
      <ul aria-labelledby={heading} className={cards}>
        {children}
      </ul>
    </div>
  );
}

/** Beside the title of a document the reader starred. */
function StarMark() {
  return (
    <span className="relative shrink-0 text-icon">
      <Star aria-hidden className="size-3.5 fill-current" />
      <span className="sr-only">Starred</span>
    </span>
  );
}

/** A document's title, as the link that opens it. Only the keyboard's current document is a tab stop. */
function DocLink({
  doc,
  active,
  onFocus,
  card = false,
}: {
  doc: HomeDoc;
  active: boolean;
  onFocus: () => void;
  card?: boolean;
}) {
  return (
    <Link
      href={`/docs/${doc.id}`}
      data-doc-link={doc.id}
      tabIndex={active ? 0 : -1}
      aria-keyshortcuts="Shift+F10"
      onFocus={onFocus}
      className={clsx(
        "block min-w-0 truncate rounded-sm text-sm font-medium text-ink hover:underline hover:decoration-line-ink hover:underline-offset-2",
        // On a card the link covers it all, and the card shows the keyboard's ring.
        card
          ? "outline-none after:absolute after:inset-0 after:content-['']"
          : "outline-offset-[-2px]",
      )}
    >
      {doc.title}
    </Link>
  );
}

/** In the grid, the card above or below: the nearest one in the next row up or down. */
function verticalNeighbour(
  container: HTMLElement | null,
  id: string,
  down: boolean,
): string | undefined {
  if (!container) return undefined;
  const cards = [...container.querySelectorAll<HTMLElement>("[data-doc]")].map((el) => ({
    id: el.dataset.doc!,
    r: el.getBoundingClientRect(),
  }));
  const me = cards.find((c) => c.id === id)?.r;
  if (!me) return undefined;
  const beyond = cards.filter(({ r }) => (down ? r.top > me.top + 1 : r.top < me.top - 1));
  if (!beyond.length) return undefined;
  const rowTop = down
    ? Math.min(...beyond.map((c) => c.r.top))
    : Math.max(...beyond.map((c) => c.r.top));
  const row = beyond.filter((c) => Math.abs(c.r.top - rowTop) < 1);
  return row.reduce((best, c) =>
    Math.abs(c.r.left - me.left) < Math.abs(best.r.left - me.left) ? c : best,
  ).id;
}

/** The client filter: a button that opens a search of the firm's clients. */
function ClientFilter({
  clientId,
  label,
  onChange,
}: {
  clientId: string | null;
  label: string | null;
  onChange: (client: PickedClient | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = Boolean(clientId);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="Filter by client"
      className="w-72"
      align="end"
      trigger={
        <button type="button" className={clsx(pill, active ? ACTIVE : IDLE)}>
          <span className="truncate">{active ? `Client: ${label ?? "a client"}` : "Client"}</span>
          <ChevronDown aria-hidden />
        </button>
      }
    >
      <ClientCombobox
        inline
        autoFocus
        label="Client"
        picked={null}
        onPick={(client) => {
          if (!client) return;
          setOpen(false);
          onChange(client);
        }}
        extra={
          active
            ? {
                label: "All clients",
                onChoose: () => {
                  setOpen(false);
                  onChange(null);
                },
              }
            : undefined
        }
      />
    </Popover>
  );
}

/** A pill that opens a short list of choices, one of which is on: Owned by, and the sort. */
function ChoiceMenu<T extends string>({
  label,
  text,
  ariaLabel,
  icon,
  active = false,
  value,
  options,
  onChange,
}: {
  label: string;
  text: string;
  ariaLabel?: string;
  icon?: React.ReactNode;
  active?: boolean;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={ariaLabel} className={clsx(pill, active ? ACTIVE : IDLE)}>
        {icon}
        <span className="truncate">{text}</span>
        <ChevronDown aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "w-56")}
        >
          <DropdownMenu.Label className={menuLabel}>{label}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
            {options.map((o) => (
              <DropdownMenu.RadioItem
                key={o.value}
                value={o.value}
                className={clsx(menuItem, "relative pr-2 pl-8")}
              >
                <span className="absolute left-2 flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {o.label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
