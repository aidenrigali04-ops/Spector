"use client";

import {
  clockTime,
  fitZoom,
  pageBox,
  pageCount,
  textWidthInches,
  upgradeLegacyIndents,
  type DocJSON,
  type PageSetup,
  type ShortcutId,
} from "@spector/core/docs";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { RotateCw, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  markDocumentOpened,
  renameDocument,
  restoreDocument,
  setDocumentPageSetup,
  starDocument,
} from "@/app/(paper)/(app)/docs/actions";
import { tabTitle } from "@/lib/title";
import type { EditorDoc } from "@/server/docs/queries";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, buttonClass } from "../ui";
import { useViewer } from "../viewer";
import { ClipboardHelp } from "./clipboard-help";
import {
  DOC_COMMAND_EVENT,
  runCommand,
  type ClipboardCommand,
  type DocUi,
  type DocView,
} from "./commands";
import { useDocFileActions } from "./doc-file-actions";
import { DocMenubar } from "./doc-menubar";
import { DocOutline, OUTLINE_WIDTH, type OutlineRoom } from "./doc-outline";
import {
  DESK_PADDING,
  DocBodySkeleton,
  DocCanvas,
  DocColumn,
  DocSheet,
  DocToolbarSkeleton,
  WHOLE_PAGE_WIDTH,
} from "./doc-page";
import { DocRuler } from "./doc-ruler";
import { savesFor, type Newer, type Snapshot } from "./doc-saves";
import { DocTitleBar, type DocFiling } from "./doc-title-bar";
import { endFind } from "./extensions/find-highlight";
import { FileUnderDialog } from "./file-under-dialog";
import type { DocFiling as Filing } from "./filing";
import { FindBox } from "./find-box";
import { FindReplaceDialog } from "./find-replace-dialog";
import { MenuSearch } from "./menu-search";
import { OpenDialog } from "./open-dialog";
import { usePageBreakFill } from "./page-break-fill";
import { PageSetupDialog } from "./page-setup-dialog";
import { usePersonSetting } from "./person-setting";
import { ShortcutList } from "./shortcut-list";
import { setSaveNavigator } from "./save-alerts";
import { useAutosave } from "./use-autosave";
import { WordCountChip, WordCountDialog } from "./word-count";
import { useZoom } from "./zoom";

/** A document as the editor opens it: the read that makes it is the server's (server/docs/queries.ts). */
export type { EditorDoc } from "@/server/docs/queries";

/** Tiptap loads with the editor, on this route only; until then the page shows lines of text. */
const DocBody = dynamic(() => import("./doc-body"), {
  ssr: false,
  loading: () => <DocBodySkeleton />,
});
/** The toolbar works the editor, so it loads with Tiptap too; until then its band is there, empty. */
const DocToolbar = dynamic(() => import("./doc-toolbar"), {
  ssr: false,
  loading: () => <DocToolbarSkeleton />,
});

const UNTITLED = "Untitled document";

/** A title as the database keeps it: trimmed, cut at 200 characters, never empty. */
const tidyTitle = (title: string) => title.trim().slice(0, 200).trimEnd() || UNTITLED;

/**
 * A document open for writing: the title bar, then the page. It saves as you type, naming the
 * revision it read, so a save never lands on newer text: if another tab or someone else saved since,
 * saving stops and the page offers Reload. The saving belongs to the tab rather than to this editor
 * (doc-saves.ts): leaving with something unsaved, it keeps saving, says so wherever the person is if
 * it can't, and an editor made again shows that text. A document in the trash opens read-only with
 * Restore; one moved to the trash while open says so, and Restore saves what was typed. Google Docs'
 * toolbar sits under the title bar (doc-toolbar.tsx); its zoom is the person's, kept in this browser.
 * The page follows the document's page setup, with the ruler over it (doc-ruler.tsx); Page setup
 * saves on its own, as rename does, not with the text. The menus sit between the title bar and the
 * toolbar (doc-menubar.tsx); what their commands ask of the page (File's dialogs, View's toggles,
 * Help's lists) is the `ui` below.
 */
export function DocEditor({ doc }: { doc: EditorDoc }) {
  const { openRecord, notify } = useShell();
  const viewer = useViewer();
  const { firm } = viewer;
  const router = useRouter();
  const editor = useRef<Editor | null>(null);
  // The same editor, as state, for the toolbar: it draws once there is one.
  const [liveEditor, setLiveEditor] = useState<Editor | null>(null);
  // This document's saves in this tab (the page keys the editor by document).
  const [saves] = useState(() => savesFor(doc));
  // The text as the server has it, with the first editor's indents in inches.
  const [opened] = useState(() => upgradeLegacyIndents(doc.content));
  const base = useRef(opened);
  // The latest text: what an editor before this one left unsaved, or saved since this page was read;
  // then what's typed here. Its JSON is made once something needs it (the editor made again).
  const [resumed] = useState(() => saves.resumeFrom(doc.revision));
  const latest = useRef<Snapshot | null>(resumed);
  const json = useRef<{ node: Snapshot; content: DocJSON } | null>(null);
  const status = useAutosave(saves);
  const stale = status === "stale";
  // Moved to the trash while open: a save was refused for it.
  const lost = status === "removed";

  const [title, setTitle] = useState(doc.title);
  const [starred, setStarred] = useState(doc.starred);
  const [removed, setRemoved] = useState(doc.removed);
  const [pageSetup, setPageSetup] = useState(doc.pageSetup);
  // What the server says now, when it says something new (opening the document again, say).
  const serverSetup = JSON.stringify(doc.pageSetup);
  const [shown, setShown] = useState({
    title: doc.title,
    starred: doc.starred,
    removed: doc.removed,
    pageSetup: serverSetup,
  });
  if (
    shown.title !== doc.title ||
    shown.starred !== doc.starred ||
    shown.removed !== doc.removed ||
    shown.pageSetup !== serverSetup
  ) {
    setShown({
      title: doc.title,
      starred: doc.starred,
      removed: doc.removed,
      pageSetup: serverSetup,
    });
    if (shown.title !== doc.title) setTitle(doc.title);
    if (shown.starred !== doc.starred) setStarred(doc.starred);
    if (shown.removed !== doc.removed) setRemoved(doc.removed);
    if (shown.pageSetup !== serverSetup) setPageSetup(doc.pageSetup);
  }

  const contentOf = useCallback((node: Snapshot): DocJSON => {
    if (json.current?.node !== node) json.current = { node, content: node.toJSON() as DocJSON };
    return json.current.content;
  }, []);
  const currentContent = useCallback(
    () => (latest.current ? contentOf(latest.current) : base.current),
    [contentOf],
  );

  const onChange = useCallback(
    (node: ProseMirrorNode) => {
      latest.current = node;
      saves.change(node);
    },
    [saves],
  );
  const onReady = useCallback((next: Editor | null) => {
    editor.current = next;
    setLiveEditor(next);
  }, []);

  // Where it's filed: the server's, or where File > Move just put it, until the server says so too.
  const serverFiling = useMemo<Filing>(
    () => ({ client: doc.client, matter: doc.matter }),
    [doc.client, doc.matter],
  );
  const filedKey = `${doc.client.id}/${doc.matter?.id ?? ""}`;
  const [moved, setMoved] = useState<{ from: string; to: Filing } | null>(null);
  const filedAs = moved && moved.from === filedKey ? moved.to : serverFiling;
  const onMoved = useCallback((to: Filing) => setMoved({ from: filedKey, to }), [filedKey]);
  const files = useDocFileActions({ docId: doc.id, saves, filing: filedAs, onMoved });

  // Insert link (⌘K or the toolbar): each opening is a new box, read from the selection then.
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkRequest, setLinkRequest] = useState(0);
  const openLink = useCallback((open: boolean) => {
    setLinkOpen(open);
    if (open) setLinkRequest((n) => n + 1);
  }, []);
  // File > Page setup.
  const [setupOpen, setSetupOpen] = useState(false);
  // Find (⌘F): each opening is a new box, from the selection then. Find and replace (⌘⇧H) takes its place.
  const [findOpen, setFindOpen] = useState(false);
  const [findRequest, setFindRequest] = useState(0);
  const [replaceOpen, setReplaceOpen] = useState(false);
  // Word count (⌘⇧C), and its count on the page while typing, which the person keeps.
  const [countOpen, setCountOpen] = useState(false);
  const [countSetting, setCountSetting] = usePersonSetting("word-count", viewer.id);
  const showCount = countSetting === "on";
  // View > Show ruler and Show outline, the person's; Full screen, for this visit.
  const [rulerSetting, setRulerSetting] = usePersonSetting("ruler", viewer.id);
  const showRuler = rulerSetting !== "off";
  const [outlineSetting, setOutlineSetting] = usePersonSetting("outline", viewer.id);
  const showOutline = outlineSetting !== "collapsed";
  const [fullScreen, setFullScreen] = useState(false);
  // File > Rename (the title's field), Move, New document and Open; Help's lists; the clipboard's help.
  const [renameRequest, setRenameRequest] = useState(0);
  const [moveOpen, setMoveOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [openerOpen, setOpenerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [clipboardHelp, setClipboardHelp] = useState<ClipboardCommand | null>(null);
  // What the commands read of the page now: the editor reads `ui` once, so it can't hold state.
  const now = useRef({ inTrash: false, shown: {} as Record<DocView, boolean> });
  useEffect(() => {
    now.current = {
      inTrash: removed || lost,
      shown: { ruler: showRuler, outline: showOutline, wordCount: showCount, fullScreen },
    };
  });
  const { makeCopy, trash } = files;
  const ui = useMemo<DocUi>(
    () => ({
      // The link box hangs from the toolbar: full screen gives way to it.
      openLink: () => {
        setFullScreen(false);
        openLink(true);
      },
      openPageSetup: () => setSetupOpen(true),
      openFind: () => {
        setFindOpen(true);
        setFindRequest((n) => n + 1);
      },
      openReplace: () => {
        setFindOpen(false);
        setReplaceOpen(true);
      },
      openWordCount: () => setCountOpen(true),
      // A person chip names a colleague: their card, not a client's contact.
      openChip: (chip) => {
        if (!chip.id || chip.kind === "date") return;
        const kind = chip.kind === "person" ? "member" : chip.kind;
        openRecord({ kind, id: chip.id, label: chip.label });
      },
      newDocument: () => setNewOpen(true),
      openDocument: () => setOpenerOpen(true),
      makeCopy: () => void makeCopy(),
      rename: () => {
        setFullScreen(false);
        setRenameRequest((n) => n + 1);
      },
      move: () => setMoveOpen(true),
      trash: () => void trash(),
      inTrash: () => now.current.inTrash,
      isShown: (view) => now.current.shown[view] ?? false,
      show: (view, on) => {
        if (view === "ruler") setRulerSetting(on ? "on" : "off");
        else if (view === "outline") setOutlineSetting(on ? "open" : "collapsed");
        else if (view === "wordCount") setCountSetting(on ? "on" : "off");
        else setFullScreen(on);
      },
      openShortcuts: () => setShortcutsOpen(true),
      openMenuSearch: () => setSearchOpen(true),
      clipboardRefused: (id) => setClipboardHelp(id),
    }),
    [openLink, openRecord, makeCopy, trash, setRulerSetting, setOutlineSetting, setCountSetting],
  );

  // The page: its size and margins, how wide its text is in inches, and Pageless.
  const box = useMemo(() => pageBox(pageSetup), [pageSetup]);
  const textWidth = textWidthInches(pageSetup);
  const pageless = pageSetup.pageless;

  // The zoom, and for Fit the desk's width.
  const [zoom, setZoom] = useZoom(viewer.id);
  const canvas = useRef<HTMLDivElement>(null);
  const [deskWidth, setDeskWidth] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    if (!el || zoom !== "fit") return;
    const observer = new ResizeObserver(() => setDeskWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [zoom]);
  // Below the width where the page is drawn whole, it already takes the desk's width: Fit is 100%. So
  // it is pageless, whose page is the desk's width.
  const scale =
    zoom === "fit"
      ? deskWidth >= 880 && !pageless
        ? fitZoom(deskWidth, box.widthPx, DESK_PADDING)
        : 1
      : zoom / 100;

  // How many pages the text takes, from its height at 100%: the page is always whole pages tall.
  const sheet = useRef<HTMLDivElement>(null);
  const [textHeight, setTextHeight] = useState(0);
  useEffect(() => {
    const text = sheet.current?.querySelector<HTMLElement>("[data-doc-text]");
    if (!text || !liveEditor || pageless) return;
    const measure = () => setTextHeight(text.getBoundingClientRect().height / scale);
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    measure();
    return () => observer.disconnect();
  }, [liveEditor, scale, pageless]);
  const pages = pageless ? 1 : pageCount(textHeight, box);
  // A page break pushes what follows to the next page.
  usePageBreakFill({ sheet, editor: liveEditor, pageless, pageHeight: box.textHeightPx, scale });

  // The outline sits beside the page when the desk has room for both, and is an icon with less; in a
  // window too narrow for the whole page it's hidden, as the ruler is.
  const area = useRef<HTMLDivElement>(null);
  const [areaWidth, setAreaWidth] = useState(0);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setAreaWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const pageSpan =
    zoom === "fit" || pageless
      ? WHOLE_PAGE_WIDTH
      : Math.max(WHOLE_PAGE_WIDTH, box.widthPx * scale + DESK_PADDING);
  const outlineRoom: OutlineRoom =
    areaWidth < WHOLE_PAGE_WIDTH
      ? "none"
      : areaWidth >= pageSpan + OUTLINE_WIDTH
        ? "beside"
        : "icon";

  // Page setup saves on its own: shown at once, and put back if the database says no.
  const changePageSetup = useCallback(
    async (next: PageSetup) => {
      const before = pageSetup;
      setPageSetup(next);
      let result: Awaited<ReturnType<typeof setDocumentPageSetup>>;
      try {
        result = await setDocumentPageSetup(doc.id, next);
      } catch {
        result = { error: "failed" };
      }
      if ("setup" in result) {
        setPageSetup(result.setup);
        return;
      }
      setPageSetup(before);
      notify(
        result.error === "missing"
          ? "This document was removed, so its page setup can't be changed."
          : "Couldn't change the page setup. Try again.",
        {
          tone: "danger",
        },
      );
    },
    [doc.id, notify, pageSetup],
  );

  // A command asked for from outside the editor's own controls (DOC_COMMAND_EVENT).
  useEffect(() => {
    const onCommand = (event: Event) => {
      const id = (event as CustomEvent<{ id?: unknown } | null>).detail?.id;
      if (typeof id === "string") runCommand(id as ShortcutId, editor.current, ui);
    };
    window.addEventListener(DOC_COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(DOC_COMMAND_EVENT, onCommand);
  }, [ui]);

  // A notice about this document, shown while it's elsewhere, names it as it's called now; its Open
  // goes through the app's router, so the tab (and the text kept in it) stays.
  useEffect(() => {
    saves.retitle(title);
  }, [saves, title]);
  useEffect(() => {
    setSaveNavigator((href) => router.push(href));
  }, [router]);

  // Newer text from the server (the document opened again while this page was kept for Back, after
  // another tab saved) is shown, unless something here isn't saved: then the next save finds out, and
  // offers Reload.
  useEffect(() => {
    if (!saves.adopt(doc.revision)) return;
    const content = upgradeLegacyIndents(doc.content);
    base.current = content;
    latest.current = null;
    editor.current?.commands.setContent(content, { emitUpdate: false });
  }, [saves, doc.revision, doc.content]);

  // Opening it puts it in the recents. A document in the trash isn't opened, only looked at.
  useEffect(() => {
    if (!removed) void markDocumentOpened(doc.id).catch(() => undefined);
  }, [doc.id, removed]);

  // ⌘S saves now, rather than saving the web page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s")
        return;
      e.preventDefault();
      void saves.flush();
      notify("Docs saves every change as you type.", { tone: "info" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saves, notify]);

  const focusText = useCallback(() => {
    requestAnimationFrame(() => editor.current?.commands.focus());
  }, []);

  // Closing find (the box or the dialog) leaves the current match selected, as Google Docs does.
  const endFinding = useCallback(() => {
    if (editor.current) endFind(editor.current, { select: true });
  }, []);
  const closeFind = useCallback(() => {
    setFindOpen(false);
    endFinding();
    focusText();
  }, [endFinding, focusText]);
  const closeReplace = useCallback(() => {
    setReplaceOpen(false);
    endFinding();
  }, [endFinding]);
  const returnToText = useCallback(
    (event: Event) => {
      event.preventDefault();
      focusText();
    },
    [focusText],
  );
  // Menu search closed: back to the text, unless the command it ran took the keyboard (a dialog).
  const returnIfFree = useCallback((event: Event) => {
    event.preventDefault();
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) editor.current?.commands.focus();
    });
  }, []);

  // Full screen hides the title bar, the menus and the toolbar; Escape brings them back (in the text,
  // the editor's LastEscape does it once nothing else in the editor wanted the key).
  useEffect(() => {
    if (!fullScreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']"))
        return;
      e.preventDefault();
      setFullScreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullScreen]);

  const rename = useCallback(
    async (next: string) => {
      const before = title;
      setTitle(tidyTitle(next));
      let result: Awaited<ReturnType<typeof renameDocument>>;
      try {
        result = await renameDocument(doc.id, next);
      } catch {
        result = { error: "failed" };
      }
      if ("title" in result) {
        setTitle(result.title);
        return;
      }
      setTitle(before);
      notify(
        result.error === "missing"
          ? "This document was removed, so it can't be renamed."
          : "Couldn't rename the document. Try again.",
        {
          tone: "danger",
        },
      );
    },
    [doc.id, notify, title],
  );

  const toggleStar = useCallback(async () => {
    const on = !starred;
    setStarred(on);
    let result: Awaited<ReturnType<typeof starDocument>>;
    try {
      result = await starDocument(doc.id, on);
    } catch {
      result = { error: "failed" };
    }
    if ("ok" in result) return;
    setStarred(!on);
    notify(
      on ? "Couldn't star the document. Try again." : "Couldn't take the star off. Try again.",
      { tone: "danger" },
    );
  }, [doc.id, notify, starred]);

  const [restoring, setRestoring] = useState(false);
  const restore = useCallback(async () => {
    setRestoring(true);
    let result: Awaited<ReturnType<typeof restoreDocument>>;
    try {
      result = await restoreDocument(doc.id);
    } catch {
      result = { error: "failed" };
    }
    setRestoring(false);
    if ("ok" in result) {
      setRemoved(false);
      // Moved to the trash while open: what was typed since saves now.
      saves.resume();
      notify("Document restored");
      focusText();
      return;
    }
    notify(
      result.error === "expired"
        ? "This document was removed more than 30 days ago, so it can't be restored."
        : result.error === "missing"
          ? "This document isn't there any more."
          : "Couldn't restore the document. Try again.",
      { tone: "danger" },
    );
  }, [doc.id, focusText, notify, saves]);

  const reload = useCallback(() => {
    // What wasn't saved is replaced by the newer text; the notice said so, so leaving doesn't ask.
    saves.discard();
    window.location.reload();
  }, [saves]);

  const filing = useMemo<DocFiling>(
    () =>
      filedAs.matter
        ? {
            kind: "matter",
            id: filedAs.matter.id,
            label: filedAs.matter.title,
            text: `${filedAs.matter.number} · ${filedAs.matter.title}`,
          }
        : {
            kind: "client",
            id: filedAs.client.id,
            label: filedAs.client.name,
            text: filedAs.client.name,
          },
    [filedAs],
  );
  // Where File > New document and Move start: where this one is filed.
  const filedHere = {
    clientId: filedAs.client.id,
    clientName: filedAs.client.name,
    matterId: filedAs.matter?.id ?? null,
  };

  const readOnly = removed || lost;
  const readOnlyReason = readOnly
    ? "This document is in the trash. Restore it to make changes."
    : stale
      ? "This document changed in another tab or by someone else. Reload it to make changes."
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <title>{tabTitle(title)}</title>
      <DocCrumbs title={title} />
      {/* Full screen hides the chrome without unmounting it, so nothing in it is lost. */}
      <div className={fullScreen ? "hidden" : "contents"}>
        <DocTitleBar
          title={title}
          onRename={readOnly ? undefined : rename}
          renameRequest={renameRequest}
          onRenameEnd={focusText}
          starred={starred}
          onStar={readOnly ? undefined : toggleStar}
          filing={filing}
          onOpenFiling={() => openRecord({ kind: filing.kind, id: filing.id, label: filing.label })}
          status={status}
          tooLarge={saves.tooLarge}
          onRetry={() => void saves.flush()}
        />
        <DocMenubar editor={liveEditor} ui={ui} active={!fullScreen} onReturn={focusText} />
        <DocToolbar
          editor={liveEditor}
          editable={!readOnly && !stale}
          zoom={zoom}
          onZoom={setZoom}
          linkOpen={linkOpen}
          linkRequest={linkRequest}
          onLinkOpenChange={openLink}
          onReturn={focusText}
          ui={ui}
        />
      </div>
      {removed ? (
        <section
          aria-label="In the trash"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6"
        >
          <Trash2 aria-hidden className="size-4 shrink-0 text-warn-mark" />
          <p className="min-w-0 flex-1 text-sm text-ink">
            This document is in the trash. Restore it to make changes.
          </p>
          <Button size="sm" variant="primary" loading={restoring} onClick={() => void restore()}>
            Restore
          </Button>
        </section>
      ) : lost ? (
        <RemovedNotice restoring={restoring} onRestore={() => void restore()} />
      ) : null}
      {stale ? (
        <StaleNotice newer={saves.newer} timeZone={firm.timezone} onReload={reload} />
      ) : null}
      <div ref={area} className="relative flex min-h-0 flex-1">
        <DocCanvas ref={canvas} pageless={pageless}>
          <DocColumn pageless={pageless}>
            <DocSheet ref={sheet} zoom={scale} box={box} pageless={pageless} pages={pages}>
              <DocBody
                content={currentContent}
                editable={!readOnly && !stale}
                onReady={onReady}
                onChange={onChange}
                ui={ui}
                textWidth={textWidth}
              />
            </DocSheet>
            {/* Drawn above the page, reached after the text. */}
            {pageless || !showRuler ? null : (
              <DocRuler
                editor={liveEditor}
                box={box}
                scale={scale}
                textWidth={textWidth}
                editable={!readOnly && !stale}
              />
            )}
          </DocColumn>
        </DocCanvas>
        {/* Drawn at the left of the page, reached after the text, as the ruler is. */}
        <DocOutline
          editor={liveEditor}
          personId={viewer.id}
          room={outlineRoom}
          pageless={pageless}
        />
        {findOpen && liveEditor ? (
          <FindBox
            key={findRequest}
            editor={liveEditor}
            onClose={closeFind}
            onOpenReplace={ui.openReplace}
          />
        ) : null}
        {showCount && liveEditor ? (
          <WordCountChip editor={liveEditor} onOpen={ui.openWordCount} />
        ) : null}
      </div>
      <PageSetupDialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        setup={pageSetup}
        onApply={(next) => void changePageSetup(next)}
        onCloseAutoFocus={returnToText}
      />
      <FindReplaceDialog
        open={replaceOpen}
        editor={liveEditor}
        readOnlyReason={readOnlyReason}
        onClose={closeReplace}
        onCloseAutoFocus={returnToText}
      />
      <WordCountDialog
        open={countOpen}
        onOpenChange={setCountOpen}
        editor={liveEditor}
        pages={pageless ? null : pages}
        showWhileTyping={showCount}
        onShowWhileTyping={(on) => setCountSetting(on ? "on" : "off")}
        onCloseAutoFocus={returnToText}
      />
      <FileUnderDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        title="New document"
        remember
        defaultFiling={filedHere}
        onPick={files.create}
        onCloseAutoFocus={returnToText}
      />
      <FileUnderDialog
        open={moveOpen}
        onOpenChange={setMoveOpen}
        title="Move document"
        description={`Pick where "${title}" is filed.`}
        confirmLabel="Move"
        defaultFiling={filedHere}
        onPick={files.move}
        onCloseAutoFocus={returnToText}
      />
      <OpenDialog open={openerOpen} onOpenChange={setOpenerOpen} onCloseAutoFocus={returnToText} />
      <ShortcutList
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        onCloseAutoFocus={returnToText}
      />
      <MenuSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        editor={liveEditor}
        ui={ui}
        onRun={(id) => {
          setSearchOpen(false);
          runCommand(id, editor.current, ui);
        }}
        onCloseAutoFocus={returnIfFree}
      />
      <ClipboardHelp
        command={clipboardHelp}
        onClose={() => setClipboardHelp(null)}
        onCloseAutoFocus={returnToText}
      />
    </div>
  );
}

/** The top bar's trail, as every record page has: the way back to Docs, then this document. */
function DocCrumbs({ title }: { title: string }) {
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link
          href="/docs"
          className="flex h-7 min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink"
        >
          <ProductLogo product="docs" size={16} />
          Docs
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        {title}
      </li>
    </TopBarCrumbs>
  );
}

/** Saving stopped because there's a newer revision: who saved it and when (in the firm's time), and Reload. */
function StaleNotice({
  newer,
  timeZone,
  onReload,
}: {
  newer: Newer | null;
  timeZone: string;
  onReload: () => void;
}) {
  const at = newer?.at ? new Date(newer.at) : null;
  const when = at && !Number.isNaN(at.getTime()) ? clockTime(at, timeZone) : null;
  const who = newer?.by && when ? `${newer.by} saved it at ${when}. ` : "";
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6"
    >
      <RotateCw aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">
          This document changed in another tab or by someone else
        </p>
        <p className="text-ink-2">
          {who}What you typed since isn&apos;t saved: copy anything you want to keep, then reload.
        </p>
      </div>
      <Button size="sm" variant="primary" onClick={onReload}>
        Reload
      </Button>
    </div>
  );
}

/** Saving stopped because the document went to the trash while it was open: Restore saves what was typed. */
function RemovedNotice({ restoring, onRestore }: { restoring: boolean; onRestore: () => void }) {
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6"
    >
      <Trash2 aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">This document was moved to the trash</p>
        <p className="text-ink-2">
          What you typed since isn&apos;t saved. Restore it to keep your changes.
        </p>
      </div>
      <Button size="sm" variant="primary" loading={restoring} onClick={onRestore}>
        Restore
      </Button>
    </div>
  );
}

/** A document that isn't there for this reader. Every reason reads the same, so it never confirms one exists. */
export function DocUnavailable() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <ProductLogo product="docs" size={40} />
      <h1 className="mt-4 text-lg font-semibold text-ink">This document isn&apos;t available</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">
        You don&apos;t have access to this document, or it doesn&apos;t exist.
      </p>
      <Link href="/docs" className={clsx(buttonClass("secondary"), "mt-5")}>
        Back to Docs
      </Link>
    </div>
  );
}

/** When the document couldn't be read: what happened, and a way to try again. */
export function DocLoadError() {
  const router = useRouter();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">Couldn&apos;t load this document</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">
        It didn&apos;t load. Try again in a moment.
      </p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => router.refresh()}>
          Try again
        </Button>
        <Link href="/docs" className={buttonClass("secondary")}>
          Back to Docs
        </Link>
      </div>
    </div>
  );
}
