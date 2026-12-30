"use client";

import {
  DOC_SCHEMA,
  IMAGE_TYPES,
  addedSince,
  changeAskedIn,
  documentLanguage,
  fitZoom,
  pageBox,
  saidIn,
  textWidthInches,
  upgradeLegacyIndents,
  type DocJSON,
  type DocStyles,
  type DocToDo,
  type LanguageId,
  type PageSetup,
  type PassageLink,
  type RewriteTarget,
  type ShortcutId,
} from "@spector/core/docs";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  markDocumentOpened,
  renameDocument,
  restoreDocument,
  saveAsTemplate,
  saveFirmStyles,
  setDocumentPageSetup,
  type TemplateError,
} from "@/app/(paper)/(app)/docs/actions";
import {
  finishImageUpload,
  resolveImages,
  startImageUpload,
} from "@/app/(paper)/(app)/docs/image-actions";
import { tabTitle } from "@/lib/title";
import type { EditorDoc } from "@/server/docs/queries";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { useIsWide } from "../shell/use-layout";
import { Button, buttonClass } from "../ui";
import { useViewer } from "../viewer";
import { DOC_COMMAND_EVENT, runCommand, type DocMode, type DocUi } from "./commands";
import { DocDialogs, type DocDialogsHandle } from "./doc-dialogs";
import { useDocFileActions } from "./doc-file-actions";
import { DocMenubar } from "./doc-menubar";
import { keptDraft } from "./draft-keep";
import type { DraftProgress } from "./draft-panel";
import { DraftLeaving, SharingUnfinished, type DraftLeavingHandle } from "./draft-leaving";
import { DraftReview } from "./draft-review";
import { draftedIn } from "./extensions/drafted";
import { focusNext, focusText as focusEditor } from "./focus-next";
import { GoneNotice, KeptNotice, OutdatedNotice, RemovedNotice, StaleNotice, ViewOnlyNotice } from "./doc-notices";
import { whyNotAClause } from "./clause-dialogs";
import { COMMENT_COLUMN } from "./comment-margin";
import { useCommentSurface } from "./comment-surface";
import type { ThreadView } from "./comments-data";
import { acceptAllSuggestions, rejectAllSuggestions } from "./extensions/suggestions";
import { ModeMenu } from "./mode-menu";
import { PhoneCommentButton, PhoneMenu } from "./phone-menu";
import { goToPassage, goToSpot, spotsAround, spotsOfPassages, spotsOfTargets } from "./go-to-passage";
import { spotsOf, targetsAt, wordsAt } from "./rewrite-selection";
import type { Brought } from "../ai/bring-in";
import type { AssistantSubject } from "./assistant-panel";
import type { WriteControl } from "./help-me-write";
import type { SelectionControl } from "./selection-spector";
import { usePhone } from "./use-phone";
import { SuggestionReview } from "./suggestion-review";
import { DocOutline, OUTLINE_WIDTH, type OutlineRoom } from "./doc-outline";
import {
  DESK_PADDING,
  DocBodySkeleton,
  DocCanvas,
  DocColumn,
  DocToolbarSkeleton,
  WHOLE_PAGE_WIDTH,
} from "./doc-page";
import { DocRuler } from "./doc-ruler";
import { savesFor, savingStopped, type Snapshot } from "./doc-saves";
import { DocTitleBar, type DocFiling, type LeaseNote } from "./doc-title-bar";
import type { DocRole } from "./roles";
import { ShareDialog } from "./share-dialog";
import { canShow, replaceDocument } from "./extensions/document";
import { endFind } from "./extensions/find-highlight";
import { starWithNotice } from "./file-calls";
import type { DocFiling as Filing } from "./filing";
import { FindBox } from "./find-box";
import { FindReplaceDialog } from "./find-replace-dialog";
import { uploadImage } from "./image-upload";
import { PagedSheet, type HeaderFooterControl } from "./header-footer";
import { PageSetupDialog } from "./page-setup-dialog";
import { setSaveNavigator } from "./save-alerts";
import { useAutosave } from "./use-autosave";
import { useDocLock } from "./use-doc-lock";
import { KeptConflictDialog, KeptConflictNotice, saveKeptApart } from "./kept-conflict";
import { useKeptText } from "./use-kept-text";
import { useDocView } from "./use-doc-view";
import { NameVersionDialog, VersionHistory } from "./version-history";
import { askVersions, VERSION_MESSAGES } from "./versions-data";
import { commentRanges, movedAnchors } from "./extensions/comments";
import type { SpellingHost } from "./extensions/spelling";
import { FirmDictionaryDialog, SpellCheckCard, SpellMenu, useSpelling } from "./spelling";
import { downloadDocument } from "./doc-download";
import { DocPrint } from "./doc-print";
import type { TemplateDraft } from "./template-dialogs";
import { TranslateDialog } from "./translate-dialog";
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

/** Spector beside the page: it loads the first time it's opened. */
const UNSAVED_COPY = "Your latest changes aren't saved yet. Try again in a moment.";
const CANT_SAVE_COPY = "Your latest changes can't be saved, so Spector can't read them. Copy what you need, then reload the page.";
const AssistantPanel = dynamic(() => import("./assistant-panel").then((m) => m.AssistantPanel), { ssr: false });
const SelectionSpector = dynamic(() => import("./selection-spector").then((m) => m.SelectionSpector), { ssr: false });
/** Draft with AI, beside the page. */
const DraftPanel = dynamic(() => import("./draft-panel").then((m) => m.DraftPanel), { ssr: false });
/** Help me write, at the caret. */
const HelpMeWrite = dynamic(() => import("./help-me-write").then((m) => m.HelpMeWrite), { ssr: false });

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
 * Help's lists) is the `ui` below. One person edits at a time (use-doc-lock.ts): anyone else reads,
 * with "<name> is editing" and Ask to edit in the title bar. Offline, the text is kept in this
 * browser and saves when the connection is back; kept text from a visit that never saved is offered
 * back (doc-notices.tsx).
 */

/** Why Save as template didn't, as its dialog says it. */
const TEMPLATE_PROBLEMS: Record<TemplateError, string> = {
  name_taken: "The firm already has a template with that name. Pick another.",
  has_images: "Templates can't hold images yet. Take them out, then save it as a template.",
  has_suggestions: "Accept or reject the suggestions first: a template holds the firm's text.",
  missing: "This document isn't there any more.",
  unread: "Part of this came from Spector and nobody has read it yet. Read it first, then save it as a template.",
  invalid: "Check the name, category and description.",
  failed: "Couldn't save the template. Try again.",
};

export function DocEditor({
  doc,
  assistant = false,
  rewrite = false,
  write = false,
  draft = false,
  proofread = false,
  fill = false,
  translate = false,
  handOn = false,
  commentSpector = false,
  findings = false,
}: {
  doc: EditorDoc;
  /** Whether Spector answers about a document here (lib/ai-features.ts "docs-read"). */
  assistant?: boolean;
  /** Whether Spector rewrites what's selected here ("docs-rewrite"). */
  rewrite?: boolean;
  /** Whether Spector writes new text at the caret here ("docs-write"). */
  write?: boolean;
  /** Whether Spector drafts a whole document here ("docs-draft"). */
  draft?: boolean;
  /** Whether Spector proofreads here ("docs-proofread"), in Ask Spector's panel. */
  proofread?: boolean;
  /** Whether Spector fills in the blanks here ("docs-fill"), in Ask Spector's panel. */
  fill?: boolean;
  /** Whether Spector translates it into a new document ("docs-translate"). */
  translate?: boolean;
  /** Whether Spector sets up tasks, events, time, messages and agreements from it ("docs-hand-on"), in Ask Spector's panel. */
  handOn?: boolean;
  /** Whether Spector drafts replies to comments, opens the change one asks for and answers about them ("docs-comments"). */
  commentSpector?: boolean;
  /** Whether Ask Spector's panel lists terms, dates and changes ("docs-findings"). */
  findings?: boolean;
}) {
  const { openRecord, notify } = useShell();
  const viewer = useViewer();
  const { firm } = viewer;
  const router = useRouter();
  const editor = useRef<Editor | null>(null);
  // The same editor, as state, for the toolbar: it draws once there is one.
  const [liveEditor, setLiveEditor] = useState<Editor | null>(null);
  // This document's saves in this tab (the page keys the editor by document); unsaved text kept in
  // the browser is this person's.
  const [saves] = useState(() => savesFor({ ...doc, person: viewer.id, firm: firm.id }));
  /** The language it was translated into, when that isn't English. */
  const language = documentLanguage(doc.content);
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
  // Saving stopped for good (a newer revision, someone else editing, the trash, a newer build, no longer theirs to edit, gone): the text
  // stays to copy.
  const stopped = savingStopped(status);

  const [title, setTitle] = useState(doc.title);
  const [starred, setStarred] = useState(doc.starred);
  const [removed, setRemoved] = useState(doc.removed);
  // What this person may do (Slice 5b): edit, comment, or only read. The Share dialog says when it changes.
  const [role, setRole] = useState<DocRole>(doc.role);
  const canEdit = role === "editor";
  const [sharing, setSharing] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const [pageSetup, setPageSetup] = useState(doc.pageSetup);
  // What the server says now, when it says something new (opening the document again, say).
  const serverSetup = JSON.stringify(doc.pageSetup);
  const [shown, setShown] = useState({
    title: doc.title,
    starred: doc.starred,
    removed: doc.removed,
    pageSetup: serverSetup,
    role: doc.role,
  });
  if (
    shown.title !== doc.title ||
    shown.starred !== doc.starred ||
    shown.removed !== doc.removed ||
    shown.pageSetup !== serverSetup ||
    shown.role !== doc.role
  ) {
    setShown({
      title: doc.title,
      starred: doc.starred,
      removed: doc.removed,
      pageSetup: serverSetup,
      role: doc.role,
    });
    if (shown.title !== doc.title) setTitle(doc.title);
    if (shown.starred !== doc.starred) setStarred(doc.starred);
    if (shown.removed !== doc.removed) setRemoved(doc.removed);
    if (shown.pageSetup !== serverSetup) setPageSetup(doc.pageSetup);
    if (shown.role !== doc.role) setRole(doc.role);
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
  // Newer text to show (another tab saved, the lease came with it) while the editor was away: Tiptap
  // destroys it while the page is hidden for Back, and makes it again from the text it had.
  const pendingNewer = useRef<{ revision: number; content: DocJSON } | null>(null);
  // Kept text offered back is withdrawn whenever newer text is shown (set once the hook below is there).
  const withdrawKept = useRef<() => void>(() => undefined);

  /**
   * Shows a newer revision, unless something here isn't saved (then the next save finds out, and offers
   * Reload). The revision the next save names moves only with the text on screen: moved without it,
   * that save would put the older text over the newer one. With no live editor it waits for the next.
   */
  const showNewer = useCallback(
    (revision: number, content: DocJSON) => {
      if (revision <= saves.revision) return;
      const live = editor.current && !editor.current.isDestroyed ? editor.current : null;
      if (!live) {
        pendingNewer.current = { revision, content };
        return;
      }
      pendingNewer.current = null;
      const next = upgradeLegacyIndents(content);
      // Saved by a newer build than this tab's, with something this one can't show: it reads only until a reload.
      if (!canShow(live, next)) {
        saves.outdate();
        return;
      }
      if (!saves.adopt(revision)) return;
      base.current = next;
      latest.current = null;
      replaceDocument(live, next, { emitUpdate: false });
      withdrawKept.current();
    },
    [saves],
  );
  const onReady = useCallback(
    (next: Editor | null) => {
      editor.current = next;
      setLiveEditor(next);
      const waiting = pendingNewer.current;
      if (next && waiting) showNewer(waiting.revision, waiting.content);
    },
    [showNewer],
  );

  // Taking the lease after reading (or opening a page kept for Back): the document as it is now.
  const showNewest = useCallback(
    ({ revision, content }: { revision: number; content: DocJSON }) => showNewer(revision, content),
    [showNewer],
  );
  const shownRevision = useCallback(() => saves.revision, [saves]);
  // Made a viewer or commenter while it's open. It reads from here on; what's typed and not saved goes once more, to be
  // refused and kept (view_only below). The server says which of the two they are.
  const cantEditNow = useCallback(() => {
    setRole("viewer");
    void saves.flush().then(() => {
      if (saves.dirty()) return;
      notify("You can't edit this document any more. Your access to it was changed.");
      router.refresh();
    });
  }, [saves, notify, router]);
  useEffect(() => {
    if (status === "view_only") router.refresh();
  }, [status, router]);
  const { lock, deciding, askToEdit, answerAsk } = useDocLock({
    docId: doc.id,
    active: !removed && !stopped && canEdit,
    revision: shownRevision,
    onText: showNewest,
    onReadOnly: cantEditNow,
  });
  // Someone else is editing: this editor reads.
  const reading = lock.kind === "other";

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
  // Word count (⌘⇧C). View's toggles (the word count while typing among them) and Full screen.
  const [countOpen, setCountOpen] = useState(false);
  // Tools > Spelling and grammar: Spell check (⌘⌥X) and the Firm dictionary; what spelling lends the editor.
  const [spellCheckOpen, setSpellCheckOpen] = useState(false);
  const [spellCheckRequest, setSpellCheckRequest] = useState(0);
  const [firmWordsOpen, setFirmWordsOpen] = useState(false);
  const spellingHost = useRef<() => SpellingHost | null>(() => null);
  // Insert > Comment and the comment list, as the commands reach them (filled once the comments are there).
  const commentUi = useRef<{ add: () => void; open: () => void; can: () => boolean }>({
    add: () => {},
    open: () => {},
    can: () => false,
  });
  // Spector beside the page (Tools > Ask Spector, ⌘J), as the commands reach it. Once opened it's kept, closed or not.
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantAsks, setAssistantAsks] = useState(0);
  const [proofAsks, setProofAsks] = useState(0);
  const proofs = proofread && assistant && doc.role === "editor";
  const [fillAsks, setFillAsks] = useState(0);
  const fills = fill && assistant && doc.role === "editor";
  const beforeAssistant = useRef<HTMLElement | null>(null);
  const toggleAssistant = useRef(() => {});
  // Draft with AI, in the same place: one of the two is open at a time. Closed, it goes on with what it's writing.
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftAsks, setDraftAsks] = useState(0);
  const [draftProgress, setDraftProgress] = useState<DraftProgress | null>(null);
  // Spector on what's selected: the words a question is about, and the rewrite's card.
  const [subject, setSubject] = useState<AssistantSubject | null>(null);
  const selectionSpector = useRef<SelectionControl>(null);
  const helpMeWrite = useRef<WriteControl>(null);
  /** One of Spector's cards in the text at a time: an empty one gives way, and one with something in it stays. */
  const clearOf = useCallback(
    (other: { holds: () => boolean; putAway: () => void } | null) => {
      if (other?.holds()) {
        notify("There's something open in the document already. Finish with it first.");
        return false;
      }
      other?.putAway();
      return true;
    },
    [notify],
  );
  const writeFor = useCallback((asked: Parameters<WriteControl["open"]>[0]) => helpMeWrite.current?.open(asked), []);
  const wide = useIsWide();
  // View > Mode (Editing, Suggesting, Viewing), and Tools > Review suggested edits.
  const [pickedMode, changeMode] = useState<DocMode>("editing");
  // Someone who may only view or comment views it, whatever was picked.
  const mode: DocMode = canEdit ? pickedMode : "viewing";
  const modeNow = useRef(mode);
  // A phone's window: text-only editing, the title bar's own menu, Add comment at the bottom.
  const phone = usePhone();
  const phoneNow = useRef(phone);
  useEffect(() => {
    modeNow.current = mode;
    phoneNow.current = phone;
  });
  const [reviewing, setReviewing] = useState(false);
  // File > Version history: the history over the page, and Name current version.
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [namingVersion, setNamingVersion] = useState(false);
  const { shown: viewShown, show } = useDocView(viewer.id);
  const { ruler: showRuler, wordCount: showCount, fullScreen } = viewShown;
  // File > Rename (the title's field); File's and Help's dialogs, and the clipboard's help.
  const [renameRequest, setRenameRequest] = useState(0);
  const dialogs = useRef<DocDialogsHandle>(null);
  const leaving = useRef<DraftLeavingHandle>(null);
  // The page's headers and footers, and the editor of the one being edited, for the toolbar.
  const headers = useRef<HeaderFooterControl>(null);
  // Tools > Translate document: once asked for it's kept, so what was translated before it was closed is too.
  const [translating, setTranslating] = useState<{ open: boolean; wanted: LanguageId | null; n: number } | null>(null);
  const openTranslate = useCallback((wanted: LanguageId | null) => {
    headers.current?.close();
    setTranslating((was) => ({ open: true, wanted, n: (was?.n ?? 0) + 1 }));
  }, [setTranslating]);
  const [headerEditor, setHeaderEditor] = useState<Editor | null>(null);
  // What the commands read of the page now: the editor reads `ui` once, so it can't hold state.
  const now = useRef({ inTrash: false, shown: viewShown });
  useEffect(() => {
    now.current = { inTrash: removed || lost, shown: viewShown };
  });
  const { makeCopy, trash } = files;
  // The firm's default styles as last heard: from the page, then from a save here.
  const firmStyles = useRef<DocStyles | null>(doc.firmStyles.styles);
  const mayEditFirmStyles = doc.firmStyles.editable;
  const saveStyles = useCallback(
    async (styles: DocStyles) => {
      let result: Awaited<ReturnType<typeof saveFirmStyles>>;
      try {
        result = await saveFirmStyles(styles);
      } catch {
        result = { error: "failed" };
      }
      if ("styles" in result) {
        firmStyles.current = result.styles;
        notify("Styles saved as the firm's defaults");
        return;
      }
      notify(
        result.error === "forbidden"
          ? "Only owners and admins can save the firm's default styles."
          : result.error === "unavailable"
            ? "Saving the firm's styles isn't available yet. Try again in a minute."
            : "Couldn't save the firm's default styles. Try again.",
        { tone: "danger" },
      );
    },
    [notify],
  );
  // File > Save as template: from the last save, so what's on screen saves first.
  const saveTemplate = useCallback(
    async (draft: TemplateDraft): Promise<string | null> => {
      await saves.flush();
      if (saves.getStatus() !== "saved")
        return "Your latest changes haven't saved yet. Try again once they save.";
      let result: Awaited<ReturnType<typeof saveAsTemplate>>;
      try {
        result = await saveAsTemplate(doc.id, draft);
      } catch {
        result = { error: "failed" };
      }
      if ("id" in result) {
        notify(
          result.approved
            ? `Saved as a template: “${draft.name}”`
            : `Saved as a template: “${draft.name}”. An admin approves it before others can use it.`,
        );
        return null;
      }
      return TEMPLATE_PROBLEMS[result.error];
    },
    [doc.id, notify, saves],
  );
  const saveNow = useCallback(() => {
    void saves.flush();
    notify("Docs saves every change as you type.", { tone: "info" });
  }, [saves, notify]);
  const openDraft = useCallback(() => {
    setAssistantOpen(false);
    setDraftOpen(true);
    setDraftAsks((n) => n + 1);
  }, []);
  const openFor = useCallback((ask: (count: (n: number) => number) => void) => {
    beforeAssistant.current = null;
    setDraftOpen(false);
    setAssistantOpen(true);
    setAssistantAsks((n) => n + 1);
    ask((n) => n + 1);
  }, []);
  const openProofread = useCallback(() => openFor(setProofAsks), [openFor]);
  const openFill = useCallback(() => openFor(setFillAsks), [openFor]);
  /** Beside the page: what's selected explained, or a question about it. Closed, the keyboard goes back to the text. */
  const askSelection = useCallback((how: AssistantSubject["how"]) => {
    const state = editor.current?.state;
    const picked = state ? targetsAt(state.doc, spotsOf(state)) : [];
    if (!state || !picked.length) return;
    const words = wordsAt(state.doc, picked.map((p) => p.spot));
    const targets = picked.map((p) => p.target);
    beforeAssistant.current = null;
    setSubject((was) => ({ words, targets, how, n: (was?.n ?? 0) + 1 }));
    setDraftOpen(false);
    setAssistantOpen(true);
    setAssistantAsks((n) => n + 1);
  }, []);
  const ui = useMemo<DocUi>(
    () => ({
      saveNow,
      share: () => setSharing(true),
      // The link box hangs from the toolbar: full screen gives way to it.
      openLink: () => {
        show("fullScreen", false);
        openLink(true);
      },
      openPageSetup: () => setSetupOpen(true),
      // Finding is in the text: a header being edited is left for it.
      openFind: () => {
        headers.current?.close();
        setSpellCheckOpen(false);
        setFindOpen(true);
        setFindRequest((n) => n + 1);
      },
      openReplace: () => {
        headers.current?.close();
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
      newDocument: () => dialogs.current?.open("new"),
      openDocument: () => dialogs.current?.open("open"),
      makeCopy: () => void makeCopy(),
      download: (format) =>
        leaving.current?.before("download", () =>
          void downloadDocument(doc.id, format, {
            flush: () => saves.flush(),
            saved: () => saves.getStatus() === "saved" || now.current.inTrash,
            notify,
          }),
        ),
      print: () => leaving.current?.before("print", () => window.print()),
      rename: () => {
        show("fullScreen", false);
        setRenameRequest((n) => n + 1);
      },
      move: () => dialogs.current?.open("move"),
      trash: () => void trash(),
      inTrash: () => now.current.inTrash,
      isShown: (view) => now.current.shown[view] ?? false,
      show,
      openShortcuts: () => dialogs.current?.open("shortcuts"),
      openMenuSearch: () => dialogs.current?.open("menuSearch"),
      clipboardRefused: (id, from = "menu") =>
        dialogs.current?.clipboardRefused({ command: id, from }),
      openTable: () => dialogs.current?.open("table"),
      firmStyles: () => firmStyles.current,
      mayEditFirmStyles: () => mayEditFirmStyles,
      saveFirmStyles: (styles) => void saveStyles(styles),
      notify: (message) => notify(message),
      openHeaderFooter: (kind) => headers.current?.open(kind) ?? false,
      leaveNested: () => {
        headers.current?.close();
        editor.current?.view.focus();
      },
      nestedEditor: () => headers.current?.editor() ?? null,
      nestedOnly: (tr) => headers.current?.nestedOnly(tr) ?? false,
      openNote: (pos) => headers.current?.openNote(pos) ?? false,
      // Spell check walks the text: a header being edited is left for it, and its card takes the find box's corner.
      openSpellCheck: () => {
        headers.current?.close();
        if (editor.current) endFind(editor.current, { select: true });
        setFindOpen(false);
        setSpellCheckRequest((n) => n + 1);
        setSpellCheckOpen(true);
      },
      openFirmDictionary: () => setFirmWordsOpen(true),
      spelling: () => spellingHost.current(),
      // The browser's file picker, from an input made for it and gone once it closes.
      chooseImages: () => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = IMAGE_TYPES.join(",");
        input.multiple = true;
        input.hidden = true;
        input.dataset.imagePicker = "";
        const done = () => input.remove();
        input.addEventListener(
          "change",
          () => {
            const picked = Array.from(input.files ?? []);
            done();
            const text = editor.current;
            if (picked.length && text && !text.isDestroyed)
              text.chain().focus().insertImageFiles(picked).run();
          },
          { once: true },
        );
        input.addEventListener("cancel", done, { once: true });
        document.body.append(input);
        input.click();
      },
      openImageAlt: () => dialogs.current?.open("imageAlt"),
      openImageSize: () => dialogs.current?.open("imageSize"),
      openMergeField: () => dialogs.current?.open("mergeField"),
      openClauses: () => dialogs.current?.open("clause"),
      saveAsClause: () => {
        if (!editor.current) return;
        const why = whyNotAClause(editor.current);
        if (why) notify(why, { tone: "danger" });
        else dialogs.current?.open("saveClause");
      },
      saveAsTemplate: () => dialogs.current?.open("saveTemplate"),
      images: {
        upload: (image) =>
          uploadImage(image, {
            start: (meta) => startImageUpload(doc.id, meta),
            finish: finishImageUpload,
          }),
        resolve: async (ids) => {
          try {
            const result = await resolveImages(doc.id, ids);
            return "ids" in result ? result.ids : null;
          } catch {
            return null;
          }
        },
        notify: (message) => notify(message, { tone: "danger" }),
      },
      addComment: () => {
        headers.current?.close();
        commentUi.current.add();
      },
      openComments: () => commentUi.current.open(),
      canComment: () => commentUi.current.can(),
      mode: () => modeNow.current,
      setMode: changeMode,
      reviewSuggestions: () => setReviewing(true),
      toggleAssistant: assistant ? () => toggleAssistant.current() : null,
      rewriteSelection: rewrite ? (style) => selectionSpector.current?.rewrite(style) : null,
      helpMeWrite: write ? () => helpMeWrite.current?.open() : null,
      draftWithAi: draft ? openDraft : null,
      proofread: proofs ? openProofread : null,
      fillBlanks: fills ? openFill : null,
      translate: translate ? () => openTranslate(null) : null,
      askSelection: assistant ? askSelection : null,
      author: () => ({ id: viewer.id, name: viewer.name }),
      phone: () => phoneNow.current,
      openVersions: () => {
        headers.current?.close();
        setVersionsOpen(true);
      },
      nameVersion: () => setNamingVersion(true),
    }),
    [
      doc.id,
      openLink,
      openRecord,
      makeCopy,
      trash,
      show,
      mayEditFirmStyles,
      saveStyles,
      notify,
      assistant,
      rewrite,
      write,
      draft,
      openDraft,
      proofs,
      openProofread,
      fills,
      openFill,
      translate,
      openTranslate,
      askSelection,
      viewer.id,
      viewer.name,
      saves,
      saveNow,
    ],
  );

  // The page: its size and margins, how wide its text is in inches, and Pageless.
  const box = useMemo(() => pageBox(pageSetup), [pageSetup]);
  const textWidth = textWidthInches(pageSetup);

  // Restore this version: what's typed saves, the newest version is sealed so the restore never joins it, then the
  // version's text goes in place of the document's as an edit of this person's: it saves, becomes the newest version,
  // and Undo takes it back.
  const restoreVersion = useCallback(
    async (content: DocJSON, label: string) => {
      const next = upgradeLegacyIndents(content);
      const fail = (message: string) => {
        notify(message, { tone: "danger" });
        return false;
      };
      const live = () => (editor.current && !editor.current.isDestroyed ? editor.current : null);
      const first = live();
      if (!first || !canShow(first, next))
        return fail("This version can't be restored in this tab. Reload the page and try again.");
      await saves.flush();
      if (saves.dirty())
        return fail(
          "Your latest changes haven't saved, so the version wasn't restored. Try again.",
        );
      const sealed = await askVersions(doc.id, { op: "seal" });
      if ("error" in sealed) return fail(VERSION_MESSAGES[sealed.error]);
      const now = live();
      if (!now) return fail("Couldn't restore the version. Try again.");
      replaceDocument(now, next, { emitUpdate: true });
      void saves.flush();
      notify(`Restored the version from ${label}`);
      return true;
    },
    [doc.id, notify, saves],
  );
  // Name current version: what's typed saves first, so the name is on the text as it is now.
  const nameCurrentVersion = useCallback(
    async (name: string) => {
      await saves.flush();
      if (saves.dirty()) {
        notify("Your latest changes haven't saved, so this version wasn't named. Try again.", {
          tone: "danger",
        });
        return false;
      }
      const answer = await askVersions(doc.id, { op: "name_current", name });
      if ("error" in answer) {
        notify(VERSION_MESSAGES[answer.error], { tone: "danger" });
        return false;
      }
      notify(`Named this version “${name}”`);
      return true;
    },
    [doc.id, notify, saves],
  );
  const prepareVersions = useCallback(() => saves.flush(), [saves]);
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

  // Real pages: the editor lays the text out on them (extensions/page-layout.ts) where the desk has
  // room for a whole page and the document isn't pageless, and says how many there are.
  const [deskWide, setDeskWide] = useState(true);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setDeskWide(el.clientWidth >= WHOLE_PAGE_WIDTH));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const paged = !pageless && deskWide;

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
  // Back to the text, or to the header or footer being edited.
  const focusText = useCallback(
    () =>
      focusNext(() => {
        if (!headers.current?.focus() && editor.current) focusEditor(editor.current);
      }),
    [],
  );

  /** Spector closed: the keyboard goes back where it was, or to the text. */
  const closeAssistant = useCallback(() => {
    setAssistantOpen(false);
    requestAnimationFrame(() => {
      const back = beforeAssistant.current;
      beforeAssistant.current = null;
      if (back?.isConnected && back !== document.body && !back.isContentEditable) back.focus({ preventScroll: true });
      else focusText();
    });
  }, [focusText]);
  useEffect(() => {
    toggleAssistant.current = () => {
      if (assistantOpen) return closeAssistant();
      beforeAssistant.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setDraftOpen(false);
      setAssistantOpen(true);
      setAssistantAsks((n) => n + 1);
    };
  });
  // Started from the Docs home, or left off in this tab: it's open as the document opens.
  const opensOnDraft = useCallback(() => draft && canEdit && !doc.removed && keptDraft(doc.id) !== null, [draft, canEdit, doc.id, doc.removed]);
  useEffect(() => {
    if (!opensOnDraft()) return;
    const timer = setTimeout(openDraft);
    return () => clearTimeout(timer);
  }, [opensOnDraft, openDraft]);
  const closeDraft = useCallback(() => {
    setDraftOpen(false);
    requestAnimationFrame(focusText);
  }, [focusText]);
  /** What Spector reads is the last save, so what's typed saves first. */
  const settle = useCallback(async () => {
    await saves.flush();
    if (!saves.dirty()) return null;
    return savingStopped(saves.getStatus()) ? CANT_SAVE_COPY : UNSAVED_COPY;
  }, [saves]);
  /** An answer read a newer save than the page shows (someone else edited it): the page catches up, so its links land. */
  const catchUp = useCallback(
    (revision: number) => {
      if (revision > saves.revision) router.refresh();
    },
    [saves, router],
  );
  /** To a passage an answer rests on: in the body's text, and the keyboard stays there. */
  const showPassage = useCallback((link: PassageLink) => {
    if (!editor.current) return false;
    headers.current?.close();
    const there = goToPassage(editor.current, link);
    if (there) beforeAssistant.current = null;
    return there;
  }, []);

  /** To a slip a proofread found, or a blank. */
  const showFix = useCallback((spot: { from: number; to: number }) => {
    if (!editor.current || editor.current.isDestroyed) return;
    headers.current?.close();
    beforeAssistant.current = null;
    goToSpot(editor.current, spot);
  }, []);

  /** Why what's listed beside the page can't be put in the text now; null when it can. */
  const cantPutIn = (to: string) =>
    writable ? null : (readOnlyReason ?? (mode === "viewing" ? `You're viewing this document. Switch to Editing or Suggesting to ${to}.` : "This document can't be edited right now."));

  /** Asked for beside the page, and done in the text by the cards that write there. What to say when it can't be, else null. */
  const openToDo = (todo: DocToDo, on: readonly RewriteTarget[] | null, picks: readonly Brought[], pressed: boolean): string | null => {
    const now = editor.current;
    const writing = todo.todo === "write";
    if (!(writing ? write : rewrite)) return "Spector answers questions here. It can't write in the document yet.";
    if (!now || !writable) return "You can't edit this document right now, so nothing can be put in it.";
    if (phone) return "On a phone, Spector answers questions here. For new text or a change, open the document on a computer.";
    if (!pressed && (helpMeWrite.current?.holds() || selectionSpector.current?.holds()))
      return "There's something open in the document already. Finish with it first, or put this in its place.";
    const spots = on ? spotsOfTargets(now.state.doc, on) : spotsOfPassages(now.state.doc, todo.at);
    if (!spots) return "The words this is for have changed or moved since Spector read them. Ask again for the document as it is now.";
    headers.current?.close();
    // Covering the page, it gives way to it, and the card has the keyboard.
    beforeAssistant.current = null;
    if (!wide) setAssistantOpen(false);
    const { request } = todo;
    if (writing) {
      // Nowhere in particular: where the caret is.
      const at = spots.at(-1)?.to ?? now.state.selection.to;
      goToSpot(now, { from: at, to: at }, false);
      selectionSpector.current?.putAway();
      helpMeWrite.current?.open({ request, picks, at });
    } else {
      if (spots[0]) goToSpot(now, spots[0], false);
      helpMeWrite.current?.putAway();
      selectionSpector.current?.change({ request, picks, spots, found: !on });
    }
    return null;
  };

  // The comments: beside the page where the desk has room for a card beside it, else in a panel. Anyone who can
  // read the document comments on it, editing or not; not in the trash.
  const readOnly = removed || lost;
  // Waiting for the lease's first answer, or handing over: it reads meanwhile.
  const editable = !readOnly && !stopped && !reading && !deciding && !handingOver && canEdit;
  const canComment = !(removed || lost) && role !== "viewer";
  const commentsBeside = paged && areaWidth >= pageSpan + COMMENT_COLUMN;
  // Viewing reads the document, the person keeping the lease if they have it; editing and suggesting write.
  const writable = editable && mode !== "viewing";
  /** The change a comment asks for, read and put in on the card a selection's change is. */
  const threadChange = {
    refused: (thread: ThreadView): string | null => {
      const now = editor.current;
      if (!now || !writable) return cantPutIn("make a change");
      if (helpMeWrite.current?.holds() || selectionSpector.current?.holds()) return "There's something open in the document already. Finish with it first.";
      return commentRanges(now.state).get(thread.id) ? null : "The words this comment was on aren't in the document any more.";
    },
    open: (thread: ThreadView) => {
      const now = editor.current;
      const range = now && commentRanges(now.state).get(thread.id);
      if (!range) return;
      const spots = spotsAround(now.state.doc, range);
      headers.current?.close();
      goToSpot(now, spots[0] ?? range, false);
      helpMeWrite.current?.putAway();
      selectionSpector.current?.change({ request: changeAskedIn(saidIn(thread)), picks: [], spots, found: true });
    },
  };

  const comments = useCommentSurface({
    docId: doc.id,
    editor: liveEditor,
    beside: commentsBeside,
    canComment,
    canReview: writable,
    viewing: mode === "viewing",
    viewerId: viewer.id,
    timeZone: firm.timezone,
    notify,
    focusText,
    spector: commentSpector && !readOnly ? { docId: doc.id, settle, onRead: catchUp, onGoTo: showPassage, change: rewrite && canEdit && !phone ? threadChange : null } : null,
  });
  // Opened from a notice (/docs/<id>?comment=<thread>): that thread, once the comments and the text are in. A notice
  // clicked with the document already open changes only the address, so it's the address that's watched.
  const threadAsked = useSearchParams().get("comment");
  const threadOpened = useRef<string | null>(null);
  const { loaded: commentsLoaded, threads: threadList, refresh: refreshComments } = comments.comments;
  const openThread = comments.openThread;
  // A thread newer than the last poll: ask for the comments now rather than at the next poll.
  useEffect(() => {
    if (threadAsked && commentsLoaded) refreshComments();
  }, [threadAsked, commentsLoaded, refreshComments]);
  useEffect(() => {
    if (!threadAsked) {
      threadOpened.current = null;
      return;
    }
    if (threadOpened.current === threadAsked || !commentsLoaded || !liveEditor) return;
    if (!threadList.some((t) => t.id === threadAsked)) return;
    threadOpened.current = threadAsked;
    requestAnimationFrame(() => openThread(threadAsked));
  }, [threadAsked, commentsLoaded, threadList, liveEditor, openThread]);
  useEffect(() => {
    commentUi.current = {
      add: comments.addComment,
      open: comments.openPanel,
      can: () => canComment,
    };
  });
  const marginWidth = commentsBeside && comments.wantsMargin ? COMMENT_COLUMN : 0;
  const outlineRoom: OutlineRoom =
    areaWidth < WHOLE_PAGE_WIDTH
      ? "none"
      : areaWidth >= pageSpan + OUTLINE_WIDTH + marginWidth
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
    showNewer(doc.revision, doc.content);
  }, [showNewer, doc.revision, doc.content]);

  // Opening it puts it in the recents. A document in the trash isn't opened, only looked at.
  useEffect(() => {
    if (!removed) void markDocumentOpened(doc.id).catch(() => undefined);
  }, [doc.id, removed]);

  // ⌘S saves now, rather than saving the web page: here wherever the keyboard is, and in the text as a command.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s")
        return;
      e.preventDefault();
      saveNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveNow]);

  // Closing find (the box or the dialog) leaves the current match selected, as Google Docs does.
  const endFinding = useCallback(() => {
    if (editor.current) endFind(editor.current, { select: true });
  }, []);
  const closeFind = useCallback(() => {
    setFindOpen(false);
    endFinding();
    focusText();
  }, [endFinding, focusText]);
  const closeSpellCheck = useCallback(() => {
    setSpellCheckOpen(false);
    focusText();
  }, [focusText]);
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
    if (!(await starWithNotice(doc.id, on, notify))) setStarred(!on);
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

  // Outdated: what was typed is kept in this browser, and the new version offers it back.
  const reloadForNewVersion = useCallback(() => window.location.reload(), []);

  const ask = useCallback(async () => {
    if (!(await askToEdit())) notify("Couldn't ask to edit. Try again.", { tone: "danger" });
  }, [askToEdit, notify]);
  // Hand over: what's typed here saves first, then the lease is the asker's. The editor reads from the
  // click on, so nothing typed during the round trip is refused once the lease is theirs.
  const handOver = useCallback(
    async (request: string, name: string | null) => {
      setHandingOver(true);
      await saves.flush();
      if (saves.getStatus() !== "saved") {
        setHandingOver(false);
        notify("Your latest changes haven't saved, so editing wasn't handed over. Try again.", {
          tone: "danger",
        });
        return;
      }
      const after = await answerAsk(request, true);
      setHandingOver(false);
      if (after === null) notify("Couldn't hand over editing. Try again.", { tone: "danger" });
      // Still theirs: the one asking had gone, or can't see the document now.
      else if (after === "held")
        notify(`${name ?? "They"} stopped asking to edit, so you're still editing.`);
    },
    [answerAsk, notify, saves],
  );
  const keepEditing = useCallback(
    async (request: string) => {
      if (!(await answerAsk(request, false)))
        notify("Couldn't answer. Try again.", { tone: "danger" });
    },
    [answerAsk, notify],
  );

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
  const holderName = lock.kind === "other" ? (lock.holder ?? "Someone else") : null;
  // After each save of theirs, the person editing writes back where the threads' text is now, once a revision.
  const reanchored = useRef(-1);
  const sendComments = comments.comments.send;
  useEffect(() => {
    if (status !== "saved" || !editable || !liveEditor || liveEditor.isDestroyed) return;
    if (reanchored.current === saves.revision) return;
    reanchored.current = saves.revision;
    const moved = movedAnchors(liveEditor.state);
    if (moved.length) void sendComments({ op: "reanchor", anchors: moved.slice(0, 1000) });
  }, [status, editable, liveEditor, saves, sendComments]);
  const readOnlyReason = readOnly
    ? "This document is in the trash. Restore it to make changes."
    : status === "gone"
      ? saves.goneBecause === "forbidden"
        ? "You can no longer edit this document. Reload it to read it as it is now."
        : "This document was deleted, or your access to it was removed."
      : !canEdit || status === "view_only"
        ? role === "commenter"
          ? "You can comment on this document, but not edit it."
          : "You can view this document, but not edit it."
        : stale
          ? "This document changed in another tab or by someone else. Reload it to make changes."
          : status === "locked"
            ? `${saves.newer?.by ?? "Someone else"} is editing this document now. Reload it to read their changes.`
            : status === "outdated"
              ? "There's a new version of Spector. Reload the page to make changes."
              : holderName
                ? `${holderName} is editing. Ask to edit to make changes.`
                : null;
  const spelling = useSpelling({
    docId: doc.id,
    editor: liveEditor,
    // The dictionary is an English one.
    on: viewShown.spelling && !language,
    editable,
    wanted: firmWordsOpen,
    notify,
  });
  useEffect(() => {
    spellingHost.current = spelling.host;
  }, [spelling.host]);
  const firstAsk = lock.kind === "held" ? lock.asks[0] : undefined;
  const lease: LeaseNote | null =
    lock.kind === "other"
      ? {
          kind: "reader",
          holder: lock.holder,
          asking: lock.asking,
          declined: lock.declined,
          onAsk: () => void ask(),
        }
      : firstAsk
        ? {
            kind: "asked",
            name: firstAsk.name,
            busy: handingOver,
            onHandOver: () => void handOver(firstAsk.id, firstAsk.name),
            onKeep: () => void keepEditing(firstAsk.id),
          }
        : null;

  // Opening it: text this browser kept from a visit that never saved is offered back, once it can be
  // edited, only while it was typed on the revision the document is at (use-kept-text.ts).
  const kept = useKeptText(saves, liveEditor !== null, editable);
  // The document as it was when Compare was pressed: read once, not on every render.
  const [comparing, setComparing] = useState<DocJSON | null>(null);
  useEffect(() => {
    withdrawKept.current = kept.withdraw;
  }, [kept.withdraw]);
  // Kept by a build from before something this document has (its footnotes): the offer says Restore takes it out.
  const keptWithout = useMemo(
    () =>
      kept.offer &&
      liveEditor &&
      !liveEditor.isDestroyed &&
      (kept.offer.text.schema ?? 0) < DOC_SCHEMA
        ? addedSince(kept.offer.text.schema, liveEditor.getJSON() as DocJSON)
        : [],
    [kept.offer, liveEditor],
  );
  const restoreKept = useCallback(async () => {
    const found = await kept.restore();
    const live = editor.current && !editor.current.isDestroyed ? editor.current : null;
    if (!found || !live || found.text.revision !== saves.revision) {
      notify(
        "This document changed since. Compare your changes to copy them or keep them as a separate draft.",
        {
          tone: "danger",
        },
      );
      return;
    }
    // Through the editor, so it saves as typing does; the browser's copy goes once that save is confirmed.
    saves.adoptKept(found.key);
    replaceDocument(live, upgradeLegacyIndents(found.text.content as DocJSON), {
      emitUpdate: true,
    });
    focusText();
  }, [kept, notify, saves, focusText]);
  const copyKept = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        notify("Copied your changes");
      } catch {
        notify("Couldn't copy. Select the text in the comparison and copy it instead.", {
          tone: "danger",
        });
      }
    },
    [notify],
  );
  const saveKeptAsDraft = useCallback(async () => {
    const conflict = kept.conflict;
    if (!conflict) return;
    const id = await saveKeptApart(doc.id, conflict.text.content);
    if (!id) {
      notify("Couldn't save a separate draft. Your changes are still kept here. Try again.", {
        tone: "danger",
      });
      return;
    }
    setComparing(null);
    await kept.settle(conflict.key);
    notify("Saved your changes as a separate draft");
    router.push(`/docs/${id}`);
  }, [kept, doc.id, notify, router]);
  const discardKept = useCallback(async () => {
    const conflict = kept.conflict;
    if (!conflict) return;
    setComparing(null);
    await kept.settle(conflict.key);
    notify("Discarded your unsaved changes");
  }, [kept, notify]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <title>{tabTitle(title)}</title>
      <DocCrumbs title={title} />
      {/* Full screen hides the chrome without unmounting it, so nothing in it is lost. */}
      <div className={fullScreen ? "hidden" : "contents"}>
        <DocTitleBar
          title={title}
          onRename={readOnly || !canEdit ? undefined : rename}
          renameRequest={renameRequest}
          onRenameEnd={focusText}
          starred={starred}
          onStar={readOnly ? undefined : toggleStar}
          filing={filing}
          onOpenFiling={() => openRecord({ kind: filing.kind, id: filing.id, label: filing.label })}
          status={status}
          tooLarge={saves.tooLarge}
          onRetry={() => void saves.flush()}
          lease={lease}
          comments={{ open: comments.open, onOpen: comments.openPanel }}
          phoneEnd={
            <>
              <ModeMenu mode={mode} onMode={changeMode} onReturn={focusText} viewOnly={!canEdit} />
              <PhoneMenu editor={liveEditor} ui={ui} onReturn={focusText} />
            </>
          }
          assistant={assistant && !readOnly ? { open: assistantOpen, onToggle: () => toggleAssistant.current() } : undefined}
          onHistory={ui.openVersions}
          access={role}
          onShare={readOnly ? undefined : () => setSharing(true)}
        />
        <DocMenubar
          editor={liveEditor}
          ui={ui}
          active={!fullScreen}
          onReturn={focusText}
          end={
            <ModeMenu mode={mode} onMode={changeMode} onReturn={focusText} viewOnly={!canEdit} />
          }
        />
        <DocToolbar
          editor={liveEditor}
          editable={writable}
          zoom={zoom}
          onZoom={setZoom}
          linkOpen={linkOpen}
          linkRequest={linkRequest}
          onLinkOpenChange={openLink}
          onReturn={focusText}
          ui={ui}
          header={headerEditor}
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
      {stale || status === "locked" ? (
        <StaleNotice
          newer={saves.newer}
          timeZone={firm.timezone}
          editing={status === "locked"}
          onReload={reload}
        />
      ) : status === "outdated" ? (
        <OutdatedNotice
          typed={saves.dirty()}
          kept={saves.keptForReload}
          onReload={reloadForNewVersion}
        />
      ) : status === "gone" ? (
        <GoneNotice because={saves.goneBecause} />
      ) : status === "view_only" ? (
        <ViewOnlyNotice comments={role === "commenter"} />
      ) : kept.offer ? (
        <KeptNotice
          at={kept.offer.text.at}
          timeZone={firm.timezone}
          without={keptWithout}
          onRestore={() => void restoreKept()}
          onDiscard={() => void kept.settle(kept.offer!.key)}
        />
      ) : kept.conflict ? (
        <KeptConflictNotice
          at={kept.conflict.text.at}
          timeZone={firm.timezone}
          onCompare={() => {
            if (liveEditor && !liveEditor.isDestroyed)
              setComparing(liveEditor.getJSON() as DocJSON);
          }}
        />
      ) : null}
      {/* Read when opened: the document as it is then, not on every keystroke. */}
      {comparing && kept.conflict ? (
        <KeptConflictDialog
          open
          onOpenChange={(open) => {
            if (!open) setComparing(null);
          }}
          kept={kept.conflict.text}
          current={comparing}
          timeZone={firm.timezone}
          onCopy={copyKept}
          onSaveApart={saveKeptAsDraft}
          onDiscard={discardKept}
        />
      ) : null}
      {/* While sections go in, the panel says how far it is; with the panel closed, this does. */}
      {liveEditor && !versionsOpen && !(draftOpen && draftProgress?.name) ? (
        <DraftReview editor={liveEditor} canWrite={writable} onGoTo={(spot) => goToSpot(liveEditor, spot)} progress={draftOpen ? null : draftProgress} onOpenDraft={openDraft} />
      ) : null}
      <div className="flex min-h-0 flex-1">
        <div ref={area} className="relative flex min-h-0 min-w-0 flex-1">
          <DocCanvas ref={canvas} pageless={pageless}>
            <DocColumn pageless={pageless}>
              <PagedSheet
                editor={liveEditor}
                editable={writable}
                paged={paged}
                zoom={scale}
                box={box}
                pageless={pageless}
                ui={ui}
                control={headers}
                onNestedEditor={setHeaderEditor}
              >
                <DocBody
                  content={currentContent}
                  editable={writable}
                  mode={mode}
                  busy={deciding}
                  onReady={onReady}
                  onChange={onChange}
                  ui={ui}
                  textWidth={textWidth}
                  keyboardElsewhere={opensOnDraft}
                />
              </PagedSheet>
              {/* Drawn above the page, reached after the text. */}
              {pageless || !showRuler ? null : (
                <DocRuler
                  editor={liveEditor}
                  box={box}
                  scale={scale}
                  textWidth={textWidth}
                  // It sets the text's paragraphs, not those of a header or a footnote being edited.
                  editable={writable && !headerEditor}
                />
              )}
            </DocColumn>
            {/* Beside the page, reached after the text and the ruler. */}
            {comments.margin(scale)}
          </DocCanvas>
          {reviewing ? (
            <SuggestionReview
              suggestions={comments.suggestions}
              canReview={writable}
              onAcceptAll={() => {
                if (liveEditor && acceptAllSuggestions(liveEditor))
                  notify("Accepted every suggestion.");
              }}
              onRejectAll={() => {
                if (liveEditor && rejectAllSuggestions(liveEditor))
                  notify("Rejected every suggestion.");
              }}
              onGoTo={comments.goToSuggestion}
              onClose={() => {
                setReviewing(false);
                focusText();
              }}
            />
          ) : null}
          {/* Drawn at the left of the page, reached after the text, as the ruler is. */}
          <DocOutline
            editor={liveEditor}
            personId={viewer.id}
            room={outlineRoom}
            pageless={pageless}
          />
          {fullScreen ? null : (
            <PhoneCommentButton editor={liveEditor} ui={ui} mode={mode} canComment={canComment} />
          )}
          {findOpen && liveEditor ? (
            <FindBox
              key={findRequest}
              editor={liveEditor}
              onClose={closeFind}
              onOpenReplace={ui.openReplace}
            />
          ) : null}
          {spellCheckOpen && editable && liveEditor ? (
            <SpellCheckCard
              key={spellCheckRequest}
              editor={liveEditor}
              spelling={spelling}
              onClose={closeSpellCheck}
            />
          ) : null}
          {showCount && liveEditor ? (
            <WordCountChip editor={liveEditor} onOpen={ui.openWordCount} />
          ) : null}
        </div>
        {/* Beside the page, which takes the room that's left; over it in a narrow window. */}
        {draftAsks > 0 && !readOnly ? (
          <DraftPanel
            editor={liveEditor}
            docId={doc.id}
            canWrite={writable}
            settle={settle}
            onRead={catchUp}
            onNamed={(name) => {
              if (title === UNTITLED && name) void rename(name);
            }}
            onProgress={setDraftProgress}
            asked={draftAsks}
            modal={!wide}
            hidden={!draftOpen}
            onClose={closeDraft}
            onFinish={() => {
              setDraftOpen(false);
              const first = liveEditor && draftedIn(liveEditor.state)[0];
              if (first) goToSpot(liveEditor, { from: first.pos + 1, to: first.pos + 1 });
            }}
          />
        ) : null}
        {assistantAsks > 0 ? (
          <AssistantPanel
            docId={doc.id}
            settle={settle}
            onRead={catchUp}
            onGoTo={showPassage}
            writes={(write || rewrite) && !readOnly && !phone}
            onToDo={openToDo}
            asked={assistantAsks}
            subject={subject}
            proof={proofs ? { editor: liveEditor, why: cantPutIn("make these fixes"), onShow: showFix } : null}
            proofAsks={proofAsks}
            fill={fills ? { editor: liveEditor, why: cantPutIn("fill these in"), onShow: showFix } : null}
            fillAsks={fillAsks}
            onTranslate={translate && !removed ? openTranslate : null}
            handOn={handOn && !removed ? { title } : null}
            comments={commentSpector ? { open: comments.open, has: (id) => threadList.some((t) => t.id === id), onOpen: openThread } : null}
            findIn={findings ? { title, matterId: doc.matter?.id ?? null, timeZone: firm.timezone } : null}
            modal={!wide}
            hidden={!assistantOpen}
            onClose={closeAssistant}
          />
        ) : null}
      </div>
      {(assistant || rewrite) && !readOnly ? (
        <SelectionSpector
          editor={liveEditor}
          docId={doc.id}
          control={selectionSpector}
          canRewrite={rewrite && writable}
          clear={() => clearOf(helpMeWrite.current)}
          onAsk={ui.askSelection}
          onWrite={write && writable ? writeFor : null}
          onGoTo={showPassage}
          quiet={phone || headerEditor !== null}
          author={viewer}
          settle={settle}
          onRead={catchUp}
          onReturn={focusText}
        />
      ) : null}
      {write && !readOnly ? (
        <HelpMeWrite
          editor={liveEditor}
          docId={doc.id}
          control={helpMeWrite}
          canWrite={writable}
          clear={() => clearOf(selectionSpector.current)}
          quiet={phone || headerEditor !== null}
          settle={settle}
          onRead={catchUp}
          onGoTo={showPassage}
          onReturn={focusText}
        />
      ) : null}
      {translating ? (
        <TranslateDialog
          open={translating.open}
          onOpenChange={(open) => setTranslating((was) => was && { ...was, open })}
          docId={doc.id}
          title={title}
          language={language}
          wanted={translating.wanted}
          asked={translating.n}
          unchecked={Boolean(liveEditor && draftedIn(liveEditor.state).some((b) => b.checks.length))}
          settle={settle}
          onMade={(id, said) => {
            setTranslating(null);
            notify(said);
            router.push(`/docs/${id}`);
          }}
          onCloseAutoFocus={returnToText}
        />
      ) : null}
      <PageSetupDialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        setup={pageSetup}
        onApply={(next) => void changePageSetup(next)}
        onCloseAutoFocus={returnToText}
      />
      {sharing ? (
        <ShareDialog
          docId={doc.id}
          title={title}
          filing={filing}
          viewerId={viewer.id}
          onClose={() => setSharing(false)}
          onRole={setRole}
          notify={(message, tone) => notify(message, tone ? { tone } : undefined)}
          unfinished={
            <SharingUnfinished
              editor={liveEditor}
              onGoTo={(spot) => {
                setSharing(false);
                if (liveEditor) goToSpot(liveEditor, spot);
              }}
            />
          }
        />
      ) : null}
      <DraftLeaving ref={leaving} editor={liveEditor} onGoTo={(spot) => liveEditor && goToSpot(liveEditor, spot)} onReturn={returnToText} />
      <FindReplaceDialog
        open={replaceOpen}
        editor={liveEditor}
        readOnlyReason={readOnlyReason}
        onClose={closeReplace}
        onCloseAutoFocus={returnToText}
      />
      <SpellMenu editor={liveEditor} spelling={spelling} />
      {comments.panel}
      <FirmDictionaryDialog
        open={firmWordsOpen}
        onOpenChange={setFirmWordsOpen}
        spelling={spelling}
        notify={notify}
        onCloseAutoFocus={returnToText}
      />
      <WordCountDialog
        open={countOpen}
        onOpenChange={setCountOpen}
        editor={liveEditor}
        paged={paged}
        showWhileTyping={showCount}
        onShowWhileTyping={(on) => show("wordCount", on)}
        onCloseAutoFocus={returnToText}
      />
      <DocPrint setup={pageSetup} onPrint={ui.print} />
      {versionsOpen ? (
        <VersionHistory
          open
          docId={doc.id}
          timeZone={firm.timezone}
          textWidth={textWidth}
          restoreBlocked={
            readOnlyReason ??
            (!editable
              ? "This document can't be edited yet."
              : mode !== "editing"
                ? "Switch to Editing to restore a version."
                : null)
          }
          prepare={prepareVersions}
          onRestore={restoreVersion}
          onClose={() => setVersionsOpen(false)}
          notify={(message, tone) => notify(message, tone ? { tone } : undefined)}
        />
      ) : null}
      <NameVersionDialog
        open={namingVersion}
        onOpenChange={setNamingVersion}
        onName={nameCurrentVersion}
        onCloseAutoFocus={returnToText}
      />
      <DocDialogs
        ref={dialogs}
        docId={doc.id}
        title={title}
        filing={filedAs}
        onCreate={files.create}
        onMove={files.move}
        approvedAtOnce={mayEditFirmStyles}
        onSaveTemplate={saveTemplate}
        editor={liveEditor}
        ui={ui}
        onRun={(id) => runCommand(id, editor.current, ui)}
        onReturn={returnToText}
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
