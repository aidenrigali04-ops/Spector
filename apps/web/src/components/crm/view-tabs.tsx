"use client";

import { openSavedView, sameState, type ViewState } from "@spector/core";
import { clsx } from "clsx";
import { ChevronDown, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { deleteView, saveView, setTabs, updateView } from "@/app/(paper)/(app)/clients/view-actions";
import type { RecordObject } from "@/server/crm/filters";
import type { SavedView } from "@/server/crm/views";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, DialogClose, Field, floating, IconButton, Input, menuItem, menuItemDanger, menuSeparator, Radios } from "../ui";
import { useOverflowEdges } from "./phone-list";
import { opensElsewhere, useIndexState } from "./record-index";

/*
 * The views above an index, as HubSpot's tabs: the built-in views and any saved view, private or
 * shared with the firm, in the order each person drags them. A tab is an address, so it opens in a
 * new browser tab, and Back returns to the last one. A changed view offers Save view and Reset.
 */

const MAX_TABS = 20;

/** What an index's query has that its views need. */
type IndexQuery = ViewState & { view: string; q: string; page: number; pageSize: number };

/** How one index opens and keeps its views: Clients, People or Matters. */
export interface ViewIndex<Q extends IndexQuery> {
  /** The built-in views, All first. */
  builtIns: readonly { key: string; label: string }[];
  /** Where the index lives, such as /clients. */
  path: string;
  defaults: Q;
  parse: (params: URLSearchParams) => Q;
  toParams: (query: Q) => URLSearchParams;
  /** What a view saved from the query keeps; null when More has no room for a built-in view's own filter. */
  viewParams: (query: Q) => string | null;
}

/** What stays as the person had it when another view opens: how they like to see the list. */
const CARRIED = ["pageSize", "layout", "pipeline"];

/** The query a tab opens: a built-in view unfiltered, or a saved view as it keeps it. */
function opened<Q extends IndexQuery>(index: ViewIndex<Q>, key: string, view: SavedView | undefined, from: Q, keepSearch = false): Q {
  const now = index.toParams(from);
  const address = new URLSearchParams();
  for (const name of keepSearch ? ["q", ...CARRIED] : CARRIED) {
    const value = now.get(name);
    if (value !== null) address.set(name, value);
  }
  if (view) return openSavedView(index.parse, view, address);
  return { ...index.parse(address), view: key };
}

/** True when the screen shows the view as it is: a saved view as it keeps it, a built-in view unfiltered. */
function unchanged<Q extends IndexQuery>(index: ViewIndex<Q>, query: Q): boolean {
  const base = query.saved ? index.parse(new URLSearchParams(query.saved.params)) : { ...index.defaults, view: query.view };
  return sameState(query, base);
}

/* ------------------------------------------------------------------------------------------------
 * The views and tabs on the page
 * ---------------------------------------------------------------------------------------------- */

type TabsChange = string[] | ((tabs: string[]) => string[]);

interface SavedViewsValue {
  object: RecordObject;
  firm: string;
  /** The saved views this person can see. */
  views: SavedView[];
  /** Their tabs, All first. */
  tabs: string[];
  /** Shows the tabs at once and keeps them; puts them back, and says so, if they can't be kept. */
  changeTabs: (change: TabsChange) => void;
  /** A view just saved or changed, before the page reloads with it. */
  putView: (view: SavedView) => void;
  dropView: (id: string) => void;
}

const SavedViewsContext = createContext<SavedViewsValue | null>(null);

function useSavedViews(): SavedViewsValue {
  const value = useContext(SavedViewsContext);
  if (!value) throw new Error("Use the view tabs inside <SavedViews>");
  return value;
}

/** Holds an index's saved views and the signed-in person's tabs, for its tabs and its toolbar. */
export function SavedViews({
  object,
  firm,
  views,
  tabs,
  missing,
  children,
}: {
  object: RecordObject;
  /** The firm's name, for "Everyone at Hale & Ortiz LLP". */
  firm: string;
  views: SavedView[];
  tabs: string[];
  /** The address asked for a view this person can't see, or that's gone: they're shown All instead. */
  missing: boolean;
  children: React.ReactNode;
}) {
  const { notify } = useShell();
  const router = useRouter();
  const pathname = usePathname();

  // The server's views and tabs, with this page's changes until the server has them too. Tabs being
  // kept aren't replaced by an older answer from the server.
  const [served, setServed] = useState({ views, tabs });
  const [localViews, setLocalViews] = useState(views);
  const [localTabs, setLocalTabs] = useState(tabs);
  const [keeping, setKeeping] = useState(0);
  if (served.views !== views || served.tabs !== tabs) {
    setServed({ views, tabs });
    if (served.views !== views) setLocalViews(views);
    if (served.tabs !== tabs && keeping === 0) setLocalTabs(tabs);
  }

  const latestTabs = useRef(localTabs);
  useEffect(() => {
    latestTabs.current = localTabs;
  }, [localTabs]);

  const changeTabs = useCallback(
    (change: TabsChange) => {
      const before = latestTabs.current;
      const next = typeof change === "function" ? change(before) : change;
      if (next.join() === before.join()) return;
      latestTabs.current = next;
      setLocalTabs(next);
      setKeeping((n) => n + 1);
      setTabs(object, next)
        .catch(() => ({ ok: false as const }))
        .then((result) => {
          if (result.ok) return;
          latestTabs.current = before;
          setLocalTabs(before);
          notify("Couldn't keep your tabs. Try again.", { tone: "danger" });
        })
        .finally(() => setKeeping((n) => n - 1));
    },
    [object, notify],
  );

  const putView = useCallback((view: SavedView) => {
    setLocalViews((list) => [...list.filter((v) => v.id !== view.id), view].sort((a, b) => a.name.localeCompare(b.name)));
  }, []);
  const dropView = useCallback((id: string) => setLocalViews((list) => list.filter((v) => v.id !== id)), []);

  // A view the address asked for that isn't theirs to see: say so once, and leave its id behind.
  const told = useRef(false);
  useEffect(() => {
    if (!missing) {
      told.current = false;
      return;
    }
    if (told.current) return;
    told.current = true;
    notify("That view isn't available");
    router.replace(pathname, { scroll: false });
  }, [missing, notify, router, pathname]);

  const value = useMemo(
    () => ({ object, firm, views: localViews, tabs: localTabs, changeTabs, putView, dropView }),
    [object, firm, localViews, localTabs, changeTabs, putView, dropView],
  );
  return <SavedViewsContext.Provider value={value}>{children}</SavedViewsContext.Provider>;
}

/** Opening, making and keeping views, for the tabs and for the toolbar's Save view. */
function useViewActions<Q extends IndexQuery>(index: ViewIndex<Q>) {
  const { query, navigate } = useIndexState<Q>();
  const saved = useSavedViews();
  const { notify } = useShell();
  const latest = useRef(query);
  useEffect(() => {
    latest.current = query;
  }, [query]);

  const go = useCallback((next: Q, history: "push" | "replace" = "push") => navigate(next, index.toParams(next), history), [navigate, index]);
  const viewOf = useCallback((key: string) => saved.views.find((v) => v.id === key), [saved.views]);

  /** Shows a view, as a tab of its own. */
  const open = useCallback(
    (key: string, view = viewOf(key)) => {
      saved.changeTabs((tabs) => (tabs.includes(key) || tabs.length >= MAX_TABS ? tabs : [...tabs, key]));
      go(opened(index, key, view, latest.current));
    },
    [saved, go, index, viewOf],
  );

  /** A view just made: a tab, on screen, with Undo. */
  const created = useCallback(
    (view: SavedView) => {
      const back = latest.current;
      saved.putView(view);
      open(view.id, view);
      notify("View created", {
        undo: {
          done: "View removed",
          run: async () => {
            const result = await deleteView(view.id).catch(() => null);
            if (!result?.ok) return false;
            saved.dropView(view.id);
            saved.changeTabs((tabs) => tabs.filter((k) => k !== view.id));
            if (latest.current.saved?.id === view.id) go(back, "replace");
            return true;
          },
        },
      });
    },
    [saved, open, notify, go],
  );

  /** The view on screen, kept as it now is, with Undo. */
  const keep = useCallback(
    async (view: SavedView): Promise<boolean> => {
      const params = index.viewParams(latest.current);
      if (params === null) return false;
      const result = await updateView({ id: view.id, params }).catch(() => null);
      if (!result?.ok) {
        notify(result?.reason === "forbidden" ? "Only the view's owner can change its filters." : "Couldn't save the view. Try again.", { tone: "danger" });
        return false;
      }
      saved.putView(result.view);
      go({ ...latest.current, saved: { id: view.id, params: result.view.params } }, "replace");
      notify("View saved", {
        undo: {
          done: "Save undone",
          run: async () => {
            const back = await updateView({ id: view.id, params: view.params }).catch(() => null);
            if (!back?.ok) return false;
            saved.putView(back.view);
            if (latest.current.saved?.id === view.id) go(opened(index, view.id, back.view, latest.current, true), "replace");
            return true;
          },
        },
      });
      return true;
    },
    [index, saved, go, notify],
  );

  /** The view on screen as it is: a saved view as it keeps it, a built-in view unfiltered. The search stays. */
  const reset = useCallback(() => {
    const now = latest.current;
    const view = now.saved ? viewOf(now.saved.id) : undefined;
    go(opened(index, view ? view.id : now.view, view, now, true), "replace");
  }, [go, index, viewOf]);

  return { query, go, open, created, keep, reset, viewOf, latest };
}

/* ------------------------------------------------------------------------------------------------
 * The tabs
 * ---------------------------------------------------------------------------------------------- */

/** `key` moved to before or after `target`, never before All. */
function placed(list: string[], key: string, target: string, after: boolean): string[] {
  const next = list.filter((k) => k !== key);
  next.splice(Math.max(1, next.indexOf(target) + (after ? 1 : 0)), 0, key);
  return next.join() === list.join() ? list : next;
}

type TabDialog = { kind: "all" } | { kind: "rename"; view: SavedView } | { kind: "duplicate"; name: string; params: string | null };

export function ViewTabs<Q extends IndexQuery>({ index, counts }: { index: ViewIndex<Q>; counts?: Partial<Record<string, number>> }) {
  const saved = useSavedViews();
  const { notify } = useShell();
  const actions = useViewActions(index);
  const { query, open, go, viewOf, latest } = actions;
  const [dialog, setDialog] = useState<TabDialog | null>(null);

  const labels = useMemo(() => new Map(index.builtIns.map((b) => [b.key, b.label])), [index.builtIns]);
  const labelOf = (key: string) => labels.get(key) ?? viewOf(key)?.name ?? "View";
  const known = (key: string) => labels.has(key) || viewOf(key) !== undefined;
  const current = query.saved?.id ?? query.view;
  const tabs = saved.tabs.filter(known);
  // A view opened by its address is a tab too, and stays one.
  const shown = tabs.includes(current) ? tabs : [...tabs, current];
  const added = useRef<string | null>(null);
  useEffect(() => {
    if (added.current === current) return;
    added.current = current;
    if (labels.has(current) || saved.views.some((v) => v.id === current)) {
      saved.changeTabs((list) => (list.includes(current) || list.length >= MAX_TABS ? list : [...list, current]));
    }
  }, [current, labels, saved]);

  // The tabs scroll sideways where they don't fit (a phone): an edge with more past it fades, and the open tab
  // is brought into view when it changes.
  const strip = useRef<HTMLUListElement>(null);
  useOverflowEdges(strip);
  useEffect(() => {
    const box = strip.current;
    const tab = box?.querySelector('[aria-current="page"]')?.closest("li");
    if (!box || !tab) return;
    // This strip alone moves, never the page around it.
    const r = tab.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.left < b.left) box.scrollLeft += r.left - b.left - 24;
    else if (r.right > b.right) box.scrollLeft += r.right - b.right + 24;
  }, [current]);

  // Dragging a tab moves it among the others as it goes; it's kept where it's let go.
  const [dragged, setDragged] = useState<string | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const list = order ?? shown;

  const close = (key: string) => {
    const left = shown[shown.indexOf(key) - 1] ?? "all";
    saved.changeTabs((tabs) => tabs.filter((k) => k !== key));
    if (current === key) open(left);
  };
  const move = (key: string, by: -1 | 1) =>
    saved.changeTabs((tabs) => {
      const next = tabs.includes(key) ? [...tabs] : [...tabs, key];
      const i = next.indexOf(key);
      const j = i + by;
      if (j < 1 || j >= next.length) return tabs;
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  const share = async (view: SavedView, visibility: "private" | "firm") => {
    const result = await updateView({ id: view.id, visibility }).catch(() => null);
    if (!result?.ok) {
      notify(
        result?.reason === "taken"
          ? `The firm already shares a view named “${view.name}”. Rename this one first.`
          : "Couldn't change who sees the view. Try again.",
        { tone: "danger" },
      );
      return;
    }
    saved.putView(result.view);
    notify(visibility === "firm" ? "View shared with the firm" : "View made private");
  };
  const remove = async (view: SavedView) => {
    const result = await deleteView(view.id).catch(() => null);
    if (!result?.ok) {
      notify(result?.reason === "forbidden" ? "Only the view's owner, or an admin for a shared view, can delete it." : "Couldn't delete the view. Try again.", {
        tone: "danger",
      });
      return;
    }
    const at = shown.indexOf(view.id);
    const wasOpen = latest.current.saved?.id === view.id;
    saved.dropView(view.id);
    saved.changeTabs((tabs) => tabs.filter((k) => k !== view.id));
    if (wasOpen) open(shown[at - 1] ?? "all");
    notify("View deleted", {
      undo: {
        done: "View restored",
        run: async () => {
          const again = await saveView({ object: saved.object, name: view.name, visibility: view.visibility, params: view.params }).catch(() => null);
          if (!again?.ok) return false;
          saved.putView(again.view);
          saved.changeTabs((tabs) => {
            const next = tabs.filter((k) => k !== again.view.id);
            next.splice(Math.max(1, Math.min(at, next.length)), 0, again.view.id);
            return next;
          });
          if (wasOpen) go(opened(index, again.view.id, again.view, latest.current));
          return true;
        },
      },
    });
  };

  return (
    <nav aria-label="Views" className="flex shrink-0 items-end gap-2 border-b border-line px-4 md:px-6">
      <ul ref={strip} className="edge-fade -mb-px flex min-w-0 items-center gap-5 overflow-x-auto [scrollbar-width:none]">
        {list.map((key, i) => {
          const selected = key === current;
          const view = viewOf(key);
          const label = labelOf(key);
          const count = counts?.[key];
          const href = (() => {
            const params = index.toParams(opened(index, key, view, query)).toString();
            return params ? `${index.path}?${params}` : index.path;
          })();
          return (
            <li
              key={key}
              draggable={key !== "all"}
              onDragStart={(e) => {
                if (key === "all") return e.preventDefault();
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", label);
                setDragged(key);
                setOrder(shown);
              }}
              onDragOver={(e) => {
                if (!dragged) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (key === dragged) return;
                const box = e.currentTarget.getBoundingClientRect();
                const after = e.clientX > box.left + box.width / 2;
                setOrder((o) => placed(o ?? shown, dragged, key, after));
              }}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={() => {
                const next = order;
                setDragged(null);
                setOrder(null);
                if (next && next.join() !== shown.join()) saved.changeTabs(next);
              }}
              className={clsx(
                "group/tab flex h-10 shrink-0 items-center gap-1 border-b-2 transition-colors duration-[var(--dur-fast)]",
                selected ? "border-cta" : "border-transparent",
                dragged === key && "opacity-50",
              )}
            >
              <Link
                href={href}
                prefetch={false}
                scroll={false}
                draggable={false}
                aria-current={selected ? "page" : undefined}
                onClick={(e) => {
                  if (opensElsewhere(e)) return;
                  e.preventDefault();
                  // The tab you're on stays as it is: only Reset throws your changes away.
                  if (!selected) open(key, view);
                }}
                className={clsx(
                  "inline-flex h-full items-center gap-1.5 rounded-t-xs text-sm font-medium transition-colors duration-[var(--dur-fast)]",
                  selected ? "text-ink" : "text-muted hover:text-ink",
                )}
              >
                {label}{" "}
                {count ? (
                  <span className={clsx("rounded-sm px-1 text-xs tabular-nums", selected ? "bg-cta-soft text-cta-ink" : "bg-surface text-muted")}>
                    {count}
                  </span>
                ) : null}
              </Link>
              <DropdownMenu.Root>
                <DropdownMenu.Trigger
                  aria-label={`${label} options`}
                  className={clsx(
                    "inline-flex size-5 items-center justify-center rounded-sm text-icon outline-none hover:bg-surface hover:text-ink focus-visible:shadow-focus data-[state=open]:bg-surface data-[state=open]:text-ink",
                    !selected && "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                  )}
                >
                  <ChevronDown aria-hidden className="size-3.5" />
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content align="start" sideOffset={6} className={floating}>
                    {view?.manage ? (
                      <DropdownMenu.Item className={menuItem} onSelect={() => setDialog({ kind: "rename", view })}>
                        Rename
                      </DropdownMenu.Item>
                    ) : null}
                    {view?.mine ? (
                      <DropdownMenu.Item className={menuItem} onSelect={() => void share(view, view.visibility === "firm" ? "private" : "firm")}>
                        {view.visibility === "firm" ? "Make private" : "Share with firm"}
                      </DropdownMenu.Item>
                    ) : null}
                    <DropdownMenu.Item
                      className={menuItem}
                      onSelect={() =>
                        setDialog({
                          kind: "duplicate",
                          name: `${label} (copy)`.slice(0, 80),
                          params: view ? view.params : index.viewParams(opened(index, key, undefined, query)),
                        })
                      }
                    >
                      Duplicate
                    </DropdownMenu.Item>
                    {key !== "all" ? (
                      <>
                        <DropdownMenu.Separator className={menuSeparator} />
                        <DropdownMenu.Item className={menuItem} disabled={i <= 1} onSelect={() => move(key, -1)}>
                          Move left
                        </DropdownMenu.Item>
                        <DropdownMenu.Item className={menuItem} disabled={i >= list.length - 1} onSelect={() => move(key, 1)}>
                          Move right
                        </DropdownMenu.Item>
                        <DropdownMenu.Item className={menuItem} onSelect={() => close(key)}>
                          Close tab
                        </DropdownMenu.Item>
                      </>
                    ) : null}
                    {view?.manage ? (
                      <>
                        <DropdownMenu.Separator className={menuSeparator} />
                        <DropdownMenu.Item className={menuItemDanger} onSelect={() => void remove(view)}>
                          Delete view
                        </DropdownMenu.Item>
                      </>
                    ) : null}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </li>
          );
        })}
      </ul>
      <IconButton label="All views" size="sm" className="mb-1.5" onClick={() => setDialog({ kind: "all" })}>
        <Plus aria-hidden />
      </IconButton>
      {dialog?.kind === "all" ? (
        <AllViewsDialog
          builtIns={index.builtIns}
          onClose={() => setDialog(null)}
          onOpen={(key) => {
            setDialog(null);
            open(key);
          }}
        />
      ) : null}
      {dialog?.kind === "rename" ? <RenameDialog view={dialog.view} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "duplicate" ? (
        <SaveViewDialog
          title="Duplicate view"
          action="Duplicate"
          initialName={dialog.name}
          params={dialog.params}
          onClose={() => setDialog(null)}
          onSaved={(view) => {
            setDialog(null);
            actions.created(view);
          }}
        />
      ) : null}
    </nav>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Save view and Reset, beside the filters
 * ---------------------------------------------------------------------------------------------- */

/**
 * Once the view on screen is changed: Reset, and Save view for the person's own view, or Save as
 * new view for a built-in view or someone else's.
 */
export function ViewChanges<Q extends IndexQuery>({ index }: { index: ViewIndex<Q> }) {
  const actions = useViewActions(index);
  const { query, viewOf } = actions;
  const [saveAs, setSaveAs] = useState(false);
  const [busy, setBusy] = useState(false);
  const view = query.saved ? viewOf(query.saved.id) : undefined;
  if (unchanged(index, query) && !saveAs) return null;
  return (
    <div className="ml-auto flex items-center gap-1.5">
      <Button variant="ghost" size="sm" onClick={actions.reset}>
        Reset
      </Button>
      {view?.mine ? (
        <Button
          size="sm"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            await actions.keep(view);
            setBusy(false);
          }}
        >
          Save view
        </Button>
      ) : (
        <Button size="sm" onClick={() => setSaveAs(true)}>
          Save as new view
        </Button>
      )}
      {saveAs ? (
        <SaveViewDialog
          title="Save as new view"
          action="Save view"
          initialName=""
          params={index.viewParams(query)}
          onClose={() => setSaveAs(false)}
          onSaved={(saved) => {
            setSaveAs(false);
            actions.created(saved);
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Dialogs
 * ---------------------------------------------------------------------------------------------- */

function NameField({ name, error, onChange }: { name: string; error: string | null; onChange: (name: string) => void }) {
  return (
    <Field label="Name" error={error ?? undefined}>
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          aria-invalid={ids.invalid || undefined}
          value={name}
          maxLength={80}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

const nameProblem = (name: string) => (!name ? "Enter a name for the view." : name.length > 80 ? "Keep the name under 80 characters." : null);

/** Saves a new view: its name, and whether only its owner or everyone at the firm sees it. */
function SaveViewDialog({
  title,
  action,
  initialName,
  params,
  onClose,
  onSaved,
}: {
  title: string;
  action: string;
  initialName: string;
  params: string | null;
  onClose: () => void;
  onSaved: (view: SavedView) => void;
}) {
  const saved = useSavedViews();
  const [name, setName] = useState(initialName);
  const [visibility, setVisibility] = useState<"private" | "firm">("private");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (problem) return setError(problem);
    if (params === null) return setError("More already has 10 filters, so this view's own filter has no room. Remove one from More, then save.");
    setBusy(true);
    const result = await saveView({ object: saved.object, name: trimmed, visibility, params }).catch(() => null);
    setBusy(false);
    if (result?.ok) return onSaved(result.view);
    setError(result?.reason === "taken" ? `There's already a view named “${trimmed}”. Choose another name.` : "Couldn't save the view. Try again.");
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={busy}>
            {action}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <NameField
          name={name}
          error={error}
          onChange={(value) => {
            setName(value);
            setError(null);
          }}
        />
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-ink">Who can see it</p>
          <Radios
            aria-label="Who can see it"
            value={visibility}
            onValueChange={(v) => setVisibility(v === "firm" ? "firm" : "private")}
            options={[
              { value: "private", label: "Only me" },
              { value: "firm", label: `Everyone at ${saved.firm}` },
            ]}
          />
        </div>
      </form>
    </Dialog>
  );
}

function RenameDialog({ view, onClose }: { view: SavedView; onClose: () => void }) {
  const saved = useSavedViews();
  const { notify } = useShell();
  const [name, setName] = useState(view.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (problem) return setError(problem);
    if (trimmed === view.name) return onClose();
    setBusy(true);
    const result = await updateView({ id: view.id, name: trimmed }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      saved.putView(result.view);
      notify("View renamed");
      return onClose();
    }
    setError(
      result?.reason === "taken"
        ? `There's already a view named “${trimmed}”. Choose another name.`
        : result?.reason === "forbidden"
          ? "Only the view's owner, or an admin for a shared view, can rename it."
          : "Couldn't rename the view. Try again.",
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Rename view"
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={busy}>
            Rename
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate>
        <NameField
          name={name}
          error={error}
          onChange={(value) => {
            setName(value);
            setError(null);
          }}
        />
      </form>
    </Dialog>
  );
}

/** Every view this person can see, to open one as a tab. */
function AllViewsDialog({
  builtIns,
  onClose,
  onOpen,
}: {
  builtIns: readonly { key: string; label: string }[];
  onClose: () => void;
  onOpen: (key: string) => void;
}) {
  const saved = useSavedViews();
  const [search, setSearch] = useState("");
  const rows = [
    ...builtIns.map((b) => ({ key: b.key, name: b.label, owner: "Built in", sharing: "Everyone" })),
    ...saved.views.map((v) => ({
      key: v.id,
      name: v.name,
      owner: v.mine ? "You" : v.ownerName,
      sharing: v.visibility === "firm" ? "Everyone" : "Only you",
    })),
  ];
  const wanted = search.trim().toLowerCase();
  const matches = wanted ? rows.filter((r) => r.name.toLowerCase().includes(wanted)) : rows;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="All views" width={600}>
      <Input
        type="search"
        aria-label="Search views"
        placeholder="Search views"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        leading={<Search aria-hidden className="size-4" />}
      />
      <div className="scroll-quiet mt-3 max-h-[min(26rem,60vh)] overflow-y-auto">
        {matches.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Name
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Owner
                </th>
                <th scope="col" className="py-2 font-medium">
                  Shared with
                </th>
              </tr>
            </thead>
            <tbody>
              {matches.map((r) => (
                <tr key={r.key} className="border-t border-line">
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => onOpen(r.key)}
                      className="rounded-xs text-left font-medium text-ink outline-none hover:text-cta-ink hover:underline focus-visible:shadow-focus"
                    >
                      {r.name}
                    </button>
                    {saved.tabs.includes(r.key) ? <span className="ml-2 text-xs text-muted">In your tabs</span> : null}
                  </td>
                  <td className="py-2 pr-3 text-ink-2">{r.owner}</td>
                  <td className="py-2 text-ink-2">{r.sharing}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-8 text-center text-sm text-muted">No views match “{search.trim()}”</p>
        )}
      </div>
    </Dialog>
  );
}
