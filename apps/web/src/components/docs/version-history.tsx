"use client";

import {
  bodyText,
  clockTime,
  dayLabel,
  diffCounts,
  diffTexts,
  versionTime,
  type DiffPart,
  type DocJSON,
} from "@spector/core/docs";
import { clsx } from "clsx";
import { ArrowLeft, MoreVertical } from "lucide-react";
import dynamic from "next/dynamic";
import { Dialog as RadixDialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Button,
  Checkbox,
  Dialog,
  IconButton,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Select,
  Skeleton,
  Tip,
} from "../ui";
import { askVersion, askVersions, VERSION_MESSAGES, type VersionView } from "./versions-data";

/*
 * File > Version history > See version history (⌘⌥⇧H), as Google Docs draws it (Slice 5): the window becomes the
 * version on its sheet, read only, with the list of versions down the right, grouped by day, newest first. Each
 * version is one stretch of one person's editing (the database groups them). A version can be named from its ⋮
 * menu, and Only show named versions narrows the list to those. Show changes compares the version with the one
 * before it, or any other, word by word (diffTexts, in @spector/core/docs). Restore this version puts its text in
 * place of the document's, through the editor, so it saves as an edit of the restorer's, becomes the newest version
 * and can be undone; only the person editing may. Back to the document, or Escape, closes it. The page mounts it
 * each time it opens, so it starts from the newest version with nothing typed.
 */

const VersionText = dynamic(() => import("./version-text"), {
  ssr: false,
  loading: () => <TextSkeleton />,
});

/** What Show changes compares the version with: nothing, the version before it, or another by its id. */
type CompareWith = "off" | "previous" | string;

export function VersionHistory({
  open,
  docId,
  timeZone,
  textWidth,
  restoreBlocked,
  prepare,
  onRestore,
  onClose,
  notify,
}: {
  open: boolean;
  docId: string;
  timeZone: string;
  /** The page's text width in inches, so the version wraps as the document does. */
  textWidth: number;
  /** Why this person can't restore now (someone else is editing, it's in the trash); null when they can. */
  restoreBlocked: string | null;
  /** What to do before the list is read: save what's typed, so the newest version has it. */
  prepare: () => Promise<void>;
  /** Restores a version's text; false when it couldn't (the page said why). */
  onRestore: (content: DocJSON, label: string) => Promise<boolean>;
  onClose: () => void;
  notify: (message: string, tone?: "danger") => void;
}) {
  const [versions, setVersions] = useState<VersionView[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [onlyNamed, setOnlyNamed] = useState(false);
  const [compareWith, setCompareWith] = useState<CompareWith>("off");
  const [naming, setNaming] = useState<{ id: string; draft: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);
  // Each version's text, once read: a version never changes but by its name.
  const [texts, setTexts] = useState<ReadonlyMap<string, DocJSON>>(new Map());
  const asking = useRef(new Set<string>());
  const refused = useRef(new Set<string>());
  const list = useRef<HTMLOListElement>(null);
  const prepareNow = useRef(prepare);
  useEffect(() => {
    prepareNow.current = prepare;
  });

  // Read when it opens: the page mounts it afresh each time.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void prepareNow
      .current()
      .catch(() => undefined)
      .then(() => askVersions(docId))
      .then((answer) => {
        if (!live) return;
        if ("error" in answer) setFailed(VERSION_MESSAGES[answer.error]);
        else {
          setVersions(answer.versions);
          setSelectedId(answer.versions[0]?.id ?? null);
        }
      });
    return () => {
      live = false;
    };
  }, [open, docId]);

  const newest = versions?.[0] ?? null;
  const shown = useMemo(
    () => (versions ?? []).filter((v, i) => !onlyNamed || v.name !== null || i === 0),
    [versions, onlyNamed],
  );
  // Tab reaches the list at the version on show, or at its first when the list leaves that one out.
  const tabStop = shown.some((v) => v.id === selectedId) ? selectedId : (shown[0]?.id ?? null);
  const selected = versions?.find((v) => v.id === selectedId) ?? null;
  const selectedAt = versions && selected ? versions.indexOf(selected) : -1;
  const baseId =
    compareWith === "off" || !versions || selectedAt < 0
      ? null
      : compareWith === "previous"
        ? (versions[selectedAt + 1]?.id ?? null)
        : compareWith === selectedId
          ? null
          : compareWith;

  // The texts on show: the selected version's, and what it's compared with. One that couldn't be read isn't asked
  // for again until it's chosen again: each toast renders the editor anew, and a new `notify` with it.
  const say = useRef(notify);
  useEffect(() => {
    say.current = notify;
  });
  useEffect(() => {
    for (const id of [selectedId, baseId]) {
      if (!id || texts.has(id) || asking.current.has(id) || refused.current.has(id)) continue;
      asking.current.add(id);
      void askVersion(docId, id).then((answer) => {
        asking.current.delete(id);
        if ("version" in answer) setTexts((t) => new Map(t).set(id, answer.version.content));
        else {
          refused.current.add(id);
          say.current(VERSION_MESSAGES[answer.error], "danger");
        }
      });
    }
  }, [docId, selectedId, baseId, texts]);

  const label = useCallback(
    (v: VersionView) => v.name ?? versionTime(new Date(v.savedAt), timeZone),
    [timeZone],
  );

  const select = (id: string) => {
    refused.current.delete(id);
    setSelectedId(id);
    setNaming(null);
  };

  const saveName = async (id: string, name: string) => {
    const answer = await askVersions(docId, { op: "name", version: id, name: name.trim() });
    if ("error" in answer) {
      notify(VERSION_MESSAGES[answer.error], "danger");
      return;
    }
    setVersions(answer.versions);
    setNaming(null);
  };

  // ↑ and ↓ move through the list, as Google Docs' does; Home and End go to its ends.
  const onListKey = (e: KeyboardEvent<HTMLOListElement>) => {
    // Only from a version's own button: a ⋮ menu's keys (its portal's too) bubble here and are its own.
    if (naming || !shown.length || e.defaultPrevented) return;
    if (!(e.target instanceof HTMLElement) || !e.target.matches("[data-version]")) return;
    const at = shown.findIndex((v) => v.id === selectedId);
    const next =
      e.key === "ArrowDown"
        ? Math.min(at + 1, shown.length - 1)
        : e.key === "ArrowUp"
          ? Math.max(at - 1, 0)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? shown.length - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    const id = shown[next]!.id;
    select(id);
    list.current?.querySelector<HTMLButtonElement>(`[data-version="${id}"]`)?.focus();
  };

  const restore = async () => {
    const text = selected ? texts.get(selected.id) : undefined;
    if (!selected || !text || restoring) return;
    setRestoring(true);
    const done = await onRestore(text, label(selected));
    setRestoring(false);
    setConfirming(false);
    if (done) onClose();
  };

  const groups = useMemo(() => {
    const out: { day: string; items: VersionView[] }[] = [];
    for (const v of shown) {
      const day = dayLabel(new Date(v.savedAt), timeZone);
      if (out[out.length - 1]?.day === day) out[out.length - 1]!.items.push(v);
      else out.push({ day, items: [v] });
    }
    return out;
  }, [shown, timeZone]);

  const compareOptions = useMemo(
    () => [
      { value: "off", label: "Off" },
      { value: "previous", label: "With the version before" },
      ...(versions ?? [])
        .filter((v) => v.id !== selectedId)
        .map((v) => ({ value: v.id, label: `With ${label(v)}` })),
    ],
    [versions, selectedId, label],
  );

  const text = selected ? texts.get(selected.id) : undefined;
  const base = baseId ? texts.get(baseId) : undefined;
  const isCurrent = selected !== null && selected.id === newest?.id;

  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <RadixDialog.Portal>
        <RadixDialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[var(--z-modal)] flex flex-col bg-desk text-ink outline-none"
          onEscapeKeyDown={(e) => {
            // Escape in a name being typed leaves the name, not the history.
            if (naming) {
              e.preventDefault();
              setNaming(null);
            }
          }}
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-paper px-2 sm:px-4">
            <RadixDialog.Close asChild>
              <IconButton label="Back to document">
                <ArrowLeft aria-hidden className="size-5" />
              </IconButton>
            </RadixDialog.Close>
            <RadixDialog.Title className="min-w-0 flex-1 truncate text-lg font-semibold">
              {selected ? label(selected) : "Version history"}
            </RadixDialog.Title>
            {selected && !isCurrent ? (
              restoreBlocked ? (
                <Tip label={restoreBlocked}>
                  <span tabIndex={0} className="rounded-md">
                    <Button variant="primary" size="sm" disabled>
                      Restore this version
                    </Button>
                  </span>
                </Tip>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!text}
                  onClick={() => setConfirming(true)}
                >
                  Restore this version
                </Button>
              )
            ) : null}
          </header>
          <div className="flex min-h-0 flex-1 max-sm:flex-col">
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 py-4 sm:px-8 sm:py-8">
              <article
                aria-label={selected ? `The version from ${label(selected)}` : "Version"}
                aria-busy={!text}
                style={{ maxWidth: `calc(${textWidth}in + 2in)` }}
                className="mx-auto min-h-[60vh] bg-paper px-5 py-6 shadow-raise ring-1 ring-line sm:px-[1in] sm:py-[1in]"
              >
                {failed ? (
                  <p role="alert" className="text-sm text-danger">
                    {failed}
                  </p>
                ) : !text ? (
                  <TextSkeleton />
                ) : baseId ? (
                  base ? (
                    <Changes before={base} after={text} />
                  ) : (
                    <TextSkeleton />
                  )
                ) : (
                  <VersionText key={selected!.id} content={text} textWidth={textWidth} />
                )}
              </article>
            </div>
            <aside
              aria-label="Versions"
              className="flex w-80 shrink-0 flex-col border-l border-line bg-paper max-sm:order-first max-sm:max-h-[45vh] max-sm:w-full max-sm:border-b max-sm:border-l-0"
            >
              <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
                <h2 className="text-sm font-semibold">Version history</h2>
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <Checkbox
                    checked={onlyNamed}
                    onCheckedChange={(on) => setOnlyNamed(on === true)}
                  />
                  Only show named versions
                </label>
                <div className="flex flex-col gap-1">
                  <span id="version-compare" className="text-xs font-medium text-ink-2">
                    Show changes
                  </span>
                  <Select
                    aria-describedby="version-compare"
                    aria-label="Show changes"
                    value={compareWith === selectedId ? "off" : compareWith}
                    onValueChange={setCompareWith}
                    options={compareOptions}
                  />
                </div>
              </div>
              {versions === null && !failed ? (
                <div
                  role="status"
                  className="flex flex-col gap-2 p-4"
                  aria-busy="true"
                  aria-label="Loading versions"
                >
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                </div>
              ) : (
                <ol
                  ref={list}
                  onKeyDown={onListKey}
                  className="scroll-quiet min-h-0 flex-1 overflow-y-auto py-2"
                >
                  {groups.map((g) => (
                    <li key={g.day}>
                      <h3 className="px-4 pt-3 pb-1 text-xs font-medium text-muted">{g.day}</h3>
                      <ul>
                        {g.items.map((v) => (
                          <VersionRow
                            key={v.id}
                            version={v}
                            current={v.id === newest?.id}
                            selected={v.id === selectedId}
                            tabStop={v.id === tabStop}
                            time={clockTime(new Date(v.savedAt), timeZone)}
                            naming={naming?.id === v.id ? naming.draft : null}
                            onSelect={() => select(v.id)}
                            onName={() => setNaming({ id: v.id, draft: v.name ?? "" })}
                            onDraft={(draft) => setNaming({ id: v.id, draft })}
                            onSave={(name) => void saveName(v.id, name)}
                            onUnname={() => void saveName(v.id, "")}
                            onCancel={() => setNaming(null)}
                          />
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              )}
            </aside>
          </div>
          <Dialog
            open={confirming}
            onOpenChange={(next) => (restoring ? undefined : setConfirming(next))}
            title="Restore this version?"
            description={
              selected
                ? `The document will read as it did at ${label(selected)}. Its text now stays in version history, and Undo takes the restore back.`
                : undefined
            }
            footer={
              <>
                <Button onClick={() => setConfirming(false)} disabled={restoring}>
                  Cancel
                </Button>
                <Button variant="primary" loading={restoring} onClick={() => void restore()}>
                  Restore
                </Button>
              </>
            }
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function VersionRow({
  version,
  current,
  selected,
  tabStop,
  time,
  naming,
  onSelect,
  onName,
  onDraft,
  onSave,
  onUnname,
  onCancel,
}: {
  version: VersionView;
  current: boolean;
  selected: boolean;
  /** Tab reaches the list here. */
  tabStop: boolean;
  /** Its time of day, under its name when it has one. */
  time: string;
  /** The name being typed for it, or null. */
  naming: string | null;
  onSelect: () => void;
  onName: () => void;
  onDraft: (draft: string) => void;
  onSave: (name: string) => void;
  onUnname: () => void;
  onCancel: () => void;
}) {
  // Name this version was picked: the menu closing leaves the keyboard in the name field.
  const toField = useRef(false);
  return (
    <li
      className={clsx(
        "group relative flex items-start gap-1 border-l-4 pr-2 pl-3",
        selected ? "border-cta bg-cta-soft" : "border-transparent hover:bg-surface",
      )}
    >
      {naming !== null ? (
        <form
          className="min-w-0 flex-1 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(naming);
          }}
        >
          <Input
            autoFocus
            aria-label="Version name"
            maxLength={100}
            value={naming}
            onChange={(e) => onDraft(e.target.value)}
            onBlur={onCancel}
            placeholder={time}
          />
        </form>
      ) : (
        <button
          type="button"
          data-version={version.id}
          aria-current={selected ? "true" : undefined}
          tabIndex={tabStop ? 0 : -1}
          onClick={onSelect}
          className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center py-2 text-left outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--cta)]"
        >
          <span
            className={clsx(
              "max-w-full truncate text-sm",
              version.name ? "font-semibold" : "font-medium",
            )}
          >
            {version.name ?? time}
          </span>
          {version.name ? <span className="text-xs text-muted">{time}</span> : null}
          {current ? <span className="text-xs text-ink-2 italic">Current version</span> : null}
          {version.authorName ? (
            <span className="flex max-w-full items-center gap-1.5 text-xs text-ink-2">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-cta" />
              <span className="truncate">{version.authorName}</span>
            </span>
          ) : null}
        </button>
      )}
      {/* Kept while a name is typed (hidden), so the menu closing never takes the keyboard from the field. */}
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={`More actions for ${version.name ?? time}`}
            hidden={naming !== null}
            className="mt-2 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-icon hover:bg-paper hover:text-ink"
          >
            <MoreVertical aria-hidden className="size-4" />
          </button>
        </MenuTrigger>
        {/* Over the history, which covers the window at the modal layer. */}
        <MenuContent
          align="end"
          className="z-[var(--z-float)]"
          onCloseAutoFocus={(e) => {
            // Name this version: the field has the keyboard.
            if (toField.current) {
              toField.current = false;
              e.preventDefault();
            }
          }}
        >
          <MenuItem
            onSelect={() => {
              toField.current = true;
              onName();
            }}
          >
            {version.name ? "Rename" : "Name this version"}
          </MenuItem>
          {version.name ? <MenuItem onSelect={onUnname}>Remove name</MenuItem> : null}
        </MenuContent>
      </Menu>
    </li>
  );
}

/** What changed from `before` to `after`, in reading order: added words tinted green, removed ones struck in red. */
function Changes({ before, after }: { before: DocJSON; after: DocJSON }) {
  const parts = useMemo(
    () => diffTexts(bodyText(before, { whole: true }), bodyText(after, { whole: true })),
    [before, after],
  );
  const { added, removed } = diffCounts(parts);
  const words = (n: number) => `${n} ${n === 1 ? "word" : "words"}`;
  return (
    <div>
      <p role="status" className="mb-4 text-sm text-ink-2">
        {added || removed
          ? `${words(added)} added, ${words(removed)} removed.`
          : "No changes to the text."}{" "}
        Formatting isn&rsquo;t compared.
      </p>
      <div
        data-version-changes=""
        className="font-serif text-[12pt] leading-[1.5] break-words whitespace-pre-wrap text-ink"
      >
        {parts.map((p: DiffPart, i) =>
          p.kind === "same" ? (
            <span key={i}>{p.text}</span>
          ) : p.kind === "added" ? (
            <ins key={i} className="bg-ok-soft text-ok underline decoration-ok-mark">
              {p.text}
            </ins>
          ) : (
            <del key={i} className="bg-danger-soft text-danger line-through">
              {p.text}
            </del>
          ),
        )}
      </div>
    </div>
  );
}

function TextSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-4" />
      <Skeleton className="h-4" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  );
}

/** File > Version history > Name current version: names the document's text as it is now. */
export function NameVersionDialog({
  open,
  onOpenChange,
  onName,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Saves what's typed, then names the newest version: true once named (else the page said why). */
  onName: (name: string) => Promise<boolean>;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // Closed, it forgets what was typed, so it opens empty.
  const close = () => {
    setName("");
    onOpenChange(false);
  };
  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const done = await onName(name.trim());
    setBusy(false);
    if (done) close();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (busy ? undefined : next ? onOpenChange(true) : close())}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Name current version"
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!name.trim()}
            onClick={() => void submit()}
          >
            Save
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input
          autoFocus
          aria-label="Version name"
          placeholder="Sent to opposing counsel"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
