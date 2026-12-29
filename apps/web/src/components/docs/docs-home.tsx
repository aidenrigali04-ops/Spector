"use client";

import { normalizeSearch } from "@spector/core";
import { docsHomeHref, type DocsHomeQuery } from "@spector/core/docs";
import { clsx } from "clsx";
import { Plus, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, use, useEffect, useMemo, useRef, useState } from "react";
import type { HomeTemplate } from "@/server/docs/queries";
import { ProductLogo } from "../brand/logos";
import { useIndexState } from "../crm/record-index";
import { useShell } from "../shell/shell-context";
import { Button, buttonClass, Dialog, DialogClose, EmptyState, Skeleton } from "../ui";
import type { PickedClient } from "./client-combobox";
import { keepDraft, NEW_DRAFT } from "./draft-keep";
import { createWithNotice } from "./file-calls";
import { FileUnderDialog } from "./file-under-dialog";
import type { DocFiling } from "./filing";
import { TemplateGallery } from "./template-gallery";
import { TemplateStrip } from "./template-strip";
import { useWordUpload } from "./word-upload";

/*
 * The Docs home, as Google Docs': a search across documents, clients and matters; "Start a new
 * document" with Blank document, Draft with AI and the templates the firm uses most; then the recent
 * documents. Starting one asks where to file it, then opens it. A search hides the strip so the
 * results come first, and Escape brings it back.
 */

/** How long typing must pause before the list follows it. */
const SEARCH_DELAY = 250;

const paramsOf = (q: DocsHomeQuery) => new URLSearchParams(docsHomeHref(q).split("?")[1] ?? "");

/** The ways to start a document from anywhere on the home: the recents' empty state uses them too. */
interface Start {
  blank: () => void;
  draft: () => void;
  /** The firm has no client yet, so a document has nowhere to be filed until one is added. */
  noClients: boolean;
  /** The firm's first client was just added: start a document filed under it. */
  clientCreated: (client: PickedClient) => void;
}

const StartContext = createContext<Start | null>(null);

export function useDocsStart(): Start {
  const start = use(StartContext);
  if (!start) throw new Error("useDocsStart needs <DocsHome> above it");
  return start;
}

export function DocsHome({
  viewerId,
  templates,
  mayApprove,
  hasClients,
  drafts = false,
  children,
}: {
  viewerId: string;
  templates: HomeTemplate[];
  /** Owners and admins: they approve the firm's waiting templates in the gallery. */
  mayApprove: boolean;
  /** Whether the firm has a client yet. Without one, starting a document offers Create client first. */
  hasClients: boolean;
  /** Whether Spector drafts a document here (lib/ai-features.ts "docs-draft"). */
  drafts?: boolean;
  children: React.ReactNode;
}) {
  const { query, navigate } = useIndexState<DocsHomeQuery>();
  const router = useRouter();
  const { notify } = useShell();
  const upload = useWordUpload();
  const searching = query.q !== "";
  // A client added here counts at once, before the page is read again.
  const [created, setCreated] = useState(false);
  const noClients = !hasClients && !created;
  const approved = useMemo(() => templates.filter((t) => t.status === "approved"), [templates]);

  // The new document's dialog keeps its template while it closes, so its title doesn't change. Started
  // from a client just added, it starts filed under that client.
  const [starting, setStarting] = useState<{
    template: HomeTemplate | null;
    open: boolean;
    /** Spector writes it: the document opens with Draft with AI beside it. */
    draft?: boolean;
    filing?: PickedClient;
  } | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  // A dialog that hands on to the next (Draft with AI to Blank, the gallery to a template) opens it once it has closed.
  const handOn = useRef<{ template: HomeTemplate | null } | null>(null);
  // Where the keyboard was when the first dialog opened: it goes back there when the last one closes.
  const opener = useRef<HTMLElement | null>(null);

  const start = useMemo(() => {
    const noteOpener = () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    };
    return {
      blank: () => {
        noteOpener();
        setStarting({ template: null, open: true });
      },
      template: (template: HomeTemplate) => {
        noteOpener();
        setStarting({ template, open: true });
      },
      draft: () => {
        noteOpener();
        if (drafts) setStarting({ template: null, open: true, draft: true });
        else setDrafting(true);
      },
      gallery: () => {
        noteOpener();
        setBrowsing(true);
      },
      clientCreated: (client: PickedClient) => {
        // The button that added it goes with the empty state: the keyboard goes to the dialog, then the page.
        opener.current = null;
        setCreated(true);
        setStarting({ template: null, open: true, filing: client });
      },
    };
  }, [drafts]);
  const startValue = useMemo<Start>(() => ({ ...start, noClients }), [start, noClients]);

  const afterClose = (e: Event) => {
    e.preventDefault();
    const next = handOn.current;
    handOn.current = null;
    if (next) setStarting({ template: next.template, open: true });
    else if (opener.current?.isConnected) opener.current.focus();
  };

  const create = async (filing: DocFiling) => {
    const template = starting?.template ?? null;
    const id = await createWithNotice(filing, template?.id ?? null, notify);
    if (!id) return false;
    if (starting?.draft) keepDraft(id, NEW_DRAFT);
    router.push(`/docs/${id}`);
    return true;
  };

  const search = (q: string) => {
    const next = { ...query, q };
    navigate(next, paramsOf(next));
  };

  return (
    <StartContext value={startValue}>
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2.5 md:px-6">
          <ProductLogo product="docs" size={28} />
          <h1 className="text-xl font-semibold text-ink max-sm:sr-only">Docs</h1>
          <DocsSearch value={query.q} onSearch={search} />
          {/* Open > Upload: a Word file as a new document. */}
          <button type="button" className={clsx(buttonClass("ghost", "md"), "ml-auto")} onClick={upload.choose}>
            <Upload aria-hidden />
            Upload
          </button>
          <Link href="/docs/trash" className={buttonClass("ghost", "md")}>
            <Trash2 aria-hidden />
            Trash
          </Link>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {searching ? null : (
            <TemplateStrip
              viewerId={viewerId}
              // The strip is the firm's usual starts: a template waiting for approval is only in the gallery.
              templates={approved}
              onBlank={start.blank}
              onDraft={start.draft}
              onTemplate={start.template}
              onGallery={start.gallery}
            />
          )}
          {children}
        </div>
      </div>

      {upload.dialog}
      <FileUnderDialog
        open={starting?.open ?? false}
        onOpenChange={(open) => setStarting((s) => s && { ...s, open })}
        title={starting?.draft ? "Draft with AI" : starting?.template ? `New ${starting.template.name}` : "New document"}
        {...(starting?.draft ? { description: "Choose who it's for. Spector reads that client's file, and next you say what you need.", confirmLabel: "Next" } : {})}
        remember
        defaultFiling={
          starting?.filing
            ? { clientId: starting.filing.id, clientName: starting.filing.name, matterId: null }
            : undefined
        }
        noClients={noClients}
        onClientCreated={() => setCreated(true)}
        onPick={create}
        onCloseAutoFocus={afterClose}
      />

      <Dialog
        open={drafting}
        onOpenChange={setDrafting}
        title="Draft with AI"
        description="Say what the document is for and Spector writes the first draft, filed under the client. Drafting arrives soon; for now, start from a blank page or a template."
        onCloseAutoFocus={afterClose}
        footer={
          <>
            <DialogClose asChild>
              <Button>Close</Button>
            </DialogClose>
            <Button
              variant="primary"
              onClick={() => {
                handOn.current = { template: null };
                setDrafting(false);
              }}
            >
              <Plus aria-hidden />
              Blank document
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-3 rounded-md bg-cta-soft px-3.5 py-3 text-sm text-ink-2">
          <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-cta" />
          <p>
            It will draft from the client&apos;s matters, your firm&apos;s templates and what you
            tell it, and every draft opens here for you to edit.
          </p>
        </div>
      </Dialog>

      <TemplateGallery
        open={browsing}
        onOpenChange={setBrowsing}
        templates={templates}
        mayApprove={mayApprove}
        onPick={(template) => {
          handOn.current = { template };
          setBrowsing(false);
        }}
        onCloseAutoFocus={afterClose}
      />
    </StartContext>
  );
}

/**
 * The home's search, as wide as Google Docs' and filled the same way. The list follows as you type,
 * after a short pause; Enter searches at once, Escape clears, and "/" jumps here from outside a field.
 */
function DocsSearch({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  // What this box last sent and was last given: a change it didn't send (Back, Clear search) shows in it.
  const [sent, setSent] = useState(value);
  const [given, setGiven] = useState(value);
  if (value !== given) {
    setGiven(value);
    if (normalizeSearch(value) !== normalizeSearch(sent)) {
      setSent(value);
      setText(value);
    }
  }

  const timer = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const send = (q: string) => {
    window.clearTimeout(timer.current);
    if (normalizeSearch(q) === normalizeSearch(sent)) return;
    setSent(q);
    onSearch(q);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      )
        return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div role="search" className="relative mx-auto w-full max-w-[640px] min-w-0">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-icon"
      />
      <input
        ref={input}
        type="search"
        aria-label="Search documents, clients and matters"
        placeholder="Search documents, clients and matters"
        value={text}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          const q = e.target.value;
          setText(q);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => send(q), SEARCH_DELAY);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") send(text);
          else if (e.key === "Escape" && text) {
            e.preventDefault();
            e.stopPropagation();
            setText("");
            send("");
          }
        }}
        className="h-10 w-full rounded-lg border border-transparent bg-surface pr-10 pl-10 text-sm text-ink transition-[background-color,border-color,box-shadow] duration-[var(--dur-fast)] outline-none placeholder:text-muted hover:bg-surface-strong focus-visible:border-cta focus-visible:bg-paper focus-visible:shadow-focus max-sm:text-[16px] [&::-webkit-search-cancel-button]:appearance-none"
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            send("");
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-icon hover:bg-surface-strong hover:text-ink"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

/** The home while it loads: the header, the strip's tiles and a few rows, in their places. */
export function DocsHomeSkeleton() {
  return (
    <div aria-hidden className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2.5 md:px-6">
        <ProductLogo product="docs" size={28} />
        <span className="text-xl font-semibold text-ink max-sm:hidden">Docs</span>
        <Skeleton className="mx-auto h-10 w-full max-w-[640px] rounded-lg" />
        <Skeleton className="h-8 w-20" />
      </div>
      <div className="border-b border-line bg-surface">
        <div className="mx-auto w-full max-w-[1100px] px-4 pt-3.5 pb-5 md:px-6">
          <Skeleton className="h-5 w-44" />
          <div className="mt-4 flex gap-4 overflow-hidden">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="w-[124px] shrink-0">
                <Skeleton className="h-[160px] w-full rounded-md" />
                <Skeleton className="mt-2 h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <RecentsSkeleton />
    </div>
  );
}

/** The recents while they load. */
export function RecentsSkeleton() {
  return (
    <div aria-hidden className="mx-auto w-full max-w-[1100px] px-4 md:px-6">
      <div className="flex items-center gap-2 pt-5 pb-3">
        <Skeleton className="mr-auto h-5 w-40" />
        <Skeleton className="h-8 w-20 rounded-full" />
        <Skeleton className="h-8 w-36 rounded-full" />
        <Skeleton className="h-8 w-44 rounded-full" />
      </div>
      <Skeleton className="mt-6 mb-3 h-4 w-16" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-3 border-b border-line px-3">
          <Skeleton className="size-5" />
          <Skeleton className="h-4 w-64 max-w-[40%]" />
          <Skeleton className="ml-auto h-4 w-32 max-sm:hidden" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

export function DocsHomeLoadError() {
  const router = useRouter();
  return (
    <EmptyState
      title="Docs didn't load"
      action={<Button onClick={() => router.refresh()}>Try again</Button>}
    >
      Check your connection and try again.
    </EmptyState>
  );
}

export function RecentsLoadError() {
  const router = useRouter();
  return (
    <EmptyState
      title="Your documents didn't load"
      action={<Button onClick={() => router.refresh()}>Try again</Button>}
    >
      Check your connection and try again.
    </EmptyState>
  );
}
