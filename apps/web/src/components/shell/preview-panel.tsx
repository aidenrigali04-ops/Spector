"use client";

import { clsx } from "clsx";
import {
  BookOpen,
  Briefcase,
  Building2,
  FileText,
  ListChecks,
  Mail,
  Signature,
  User,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { RefKind } from "@/lib/sample-data";
import { usePersistentState } from "@/lib/use-persistent-state";
import { IconButton } from "../ui";
import { DocumentView, RecordView, SendView, SourcesView, StepsView } from "./preview-views";
import { useShell, type PreviewTab } from "./shell-context";

/** A record's tab says what kind of record it is; files and the rest share the document icon. */
const RECORD_ICON: Partial<Record<RefKind, LucideIcon>> = {
  client: Building2,
  person: User,
  matter: Briefcase,
  email: Mail,
};

const MIN = 380;
const DEFAULT_SHARE = 0.44;
const MAX_SHARE = 0.6;

interface TabDef {
  id: PreviewTab;
  label: string;
  Icon: LucideIcon;
  count?: number;
  closable?: boolean;
}

/**
 * The preview, Spector's equivalent of Manus's computer: the document being drafted, the
 * sources an answer used, and the steps it took. Chips anywhere in the app open their record here.
 *
 * Split view from 1280px (drag the edge or use the arrow keys to resize, double-click to reset),
 * a slide-over on tablets, and a full-screen sheet on phones. Esc closes it.
 */
export function PreviewPanel() {
  const { chat, preview, closePreview, openPreview, dismissTab } = useShell();
  const [stored, setStored] = usePersistentState("spector:preview-width", "0");
  const width = Number(stored) || 0;
  const dragging = useRef(false);
  const tabRefs = useRef(new Map<PreviewTab, HTMLButtonElement>());

  useEffect(() => {
    if (!preview.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Esc in the composer belongs to the composer (it closes its menus first).
      if (
        (e.target as HTMLElement | null)?.closest("#composer-input, [role='dialog'], [role='menu']")
      )
        return;
      closePreview();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview.open, closePreview]);

  if (!preview.open) return null;

  const tabs: TabDef[] = [];
  if (chat?.doc) tabs.push({ id: "document", label: "Document", Icon: FileText });
  if (chat) {
    tabs.push({ id: "sources", label: "Sources", Icon: BookOpen, count: chat.sources.length });
    tabs.push({ id: "steps", label: "Steps", Icon: ListChecks });
  }
  if (preview.tab === "send")
    tabs.push({ id: "send", label: "Send for signature", Icon: Signature, closable: true });
  if (preview.record) {
    const Icon = RECORD_ICON[preview.record.kind] ?? FileText;
    tabs.push({ id: "record", label: preview.record.label, Icon, closable: true });
  }
  const current = tabs.find((t) => t.id === preview.tab) ?? tabs[0];
  if (!current) return null;

  const clamp = (px: number) =>
    Math.round(Math.min(window.innerWidth * MAX_SHARE, Math.max(MIN, px)));
  // The handle says how wide the preview is, as a share of the window (the panel only renders in the browser).
  const windowWidth = typeof window === "undefined" ? 1440 : window.innerWidth;
  const percent = (px: number) => Math.round((100 * px) / windowWidth);
  const share = {
    min: percent(MIN),
    max: Math.round(MAX_SHARE * 100),
    now: percent(width || windowWidth * DEFAULT_SHARE),
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragging.current) setStored(String(clamp(window.innerWidth - e.clientX)));
  };
  const onResizeKey = (e: React.KeyboardEvent) => {
    const now = width || window.innerWidth * DEFAULT_SHARE;
    const step = e.shiftKey ? 64 : 16;
    if (e.key === "ArrowLeft") setStored(String(clamp(now + step)));
    else if (e.key === "ArrowRight") setStored(String(clamp(now - step)));
    else return;
    e.preventDefault();
  };

  // Arrow keys move between tabs, as in any tab list; Delete closes a tab that can be closed.
  const onTabKey = (e: React.KeyboardEvent) => {
    if ((e.key === "Delete" || e.key === "Backspace") && current.closable) {
      e.preventDefault();
      dismissTab(current.id as "record" | "send");
      return;
    }
    const i = tabs.findIndex((t) => t.id === current.id);
    const next =
      e.key === "ArrowRight"
        ? tabs[(i + 1) % tabs.length]
        : e.key === "ArrowLeft"
          ? tabs[(i - 1 + tabs.length) % tabs.length]
          : null;
    if (!next) return;
    e.preventDefault();
    openPreview(next.id);
    tabRefs.current.get(next.id)?.focus();
  };

  return (
    <>
      {/* Below 1280px the preview covers the page, so a scrim shows it can be dismissed. */}
      <div
        aria-hidden
        onClick={closePreview}
        className="fixed inset-0 z-[var(--z-drawer)] hidden bg-[rgb(14_20_34/0.2)] animate-fade md:block xl:hidden"
      />
      <aside
        aria-label="Preview"
        style={
          {
            "--preview-w": width ? `${width}px` : `${DEFAULT_SHARE * 100}vw`,
          } as React.CSSProperties
        }
        className={clsx(
          "fixed inset-0 z-[var(--z-drawer)] flex flex-col bg-paper animate-rise",
          // Tablets: a sheet of paper sliding over the page.
          "md:inset-y-[var(--gutter)] md:right-[var(--gutter)] md:left-auto md:w-[min(560px,92vw)] md:rounded-lg md:shadow-modal md:animate-sheet",
          // Desktops: a second paper panel on the desk, beside the work.
          "xl:relative xl:inset-auto xl:z-auto xl:my-[var(--gutter)] xl:mr-[var(--gutter)] xl:w-[var(--preview-w)] xl:max-w-[60vw] xl:min-w-[380px] xl:shrink-0 xl:border xl:border-line xl:shadow-xs xl:animate-none",
        )}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize preview"
          aria-valuemin={share.min}
          aria-valuemax={share.max}
          aria-valuenow={share.now}
          aria-valuetext={`${share.now}% of the window`}
          tabIndex={0}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={onPointerMove}
          onPointerUp={() => (dragging.current = false)}
          onDoubleClick={() => setStored("0")}
          onKeyDown={onResizeKey}
          className="absolute inset-y-3 -left-[7px] z-[var(--z-sticky)] hidden w-1.5 cursor-col-resize rounded-full transition-colors hover:bg-cta-line focus-visible:bg-cta-line focus-visible:outline-none xl:block"
        />

        <div className="flex h-[var(--topbar-h)] shrink-0 items-center gap-1 border-b border-line pr-2 pl-3">
          <div
            role="tablist"
            aria-label="Preview"
            className="scroll-quiet flex min-w-0 flex-1 items-center gap-0.5 self-stretch overflow-x-auto"
            onKeyDown={onTabKey}
          >
            {tabs.map((t) => {
              const selected = t.id === current.id;
              return (
                <div
                  key={t.id}
                  className={clsx(
                    "relative flex shrink-0 items-center self-stretch",
                    t.closable && "min-w-0 shrink",
                  )}
                >
                  <button
                    ref={(el) => {
                      if (el) tabRefs.current.set(t.id, el);
                      else tabRefs.current.delete(t.id);
                    }}
                    type="button"
                    role="tab"
                    id={`preview-tab-${t.id}`}
                    aria-selected={selected}
                    aria-controls="preview-body"
                    aria-keyshortcuts={t.closable ? "Delete" : undefined}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => openPreview(t.id)}
                    className={clsx(
                      "flex h-8 min-w-0 items-center gap-1.5 rounded-md px-2 text-sm transition-colors [&>svg]:size-3.5 [&>svg]:shrink-0",
                      selected
                        ? "font-medium text-ink"
                        : "text-muted hover:bg-surface hover:text-ink",
                      t.closable && "pr-8",
                    )}
                  >
                    <t.Icon aria-hidden />
                    <span className="truncate">{t.label}</span>
                    {t.count ? (
                      <span className="rounded-xs bg-surface px-1 text-2xs text-muted tabular-nums">
                        {t.count}
                      </span>
                    ) : null}
                  </button>
                  {t.closable ? (
                    // A tab list holds only tabs, so the close mark is for the pointer; the keyboard closes a tab with Delete.
                    <span
                      aria-hidden
                      title={`Close ${t.label}`}
                      onClick={() => dismissTab(t.id as "record" | "send")}
                      className="absolute right-1 flex size-6 cursor-pointer items-center justify-center rounded-sm text-icon hover:bg-surface-strong hover:text-ink"
                    >
                      <X className="size-3" />
                    </span>
                  ) : null}
                  {/* Where you are is blue, as in the rail. */}
                  {selected ? (
                    <span
                      aria-hidden
                      className="absolute inset-x-2 -bottom-px h-0.5 rounded-t-xs bg-cta"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
          <IconButton label="Close preview" shortcut="Esc" onClick={closePreview}>
            <X />
          </IconButton>
        </div>

        <div
          id="preview-body"
          role="tabpanel"
          aria-labelledby={`preview-tab-${current.id}`}
          className="scroll-quiet min-h-0 flex-1 overflow-y-auto rounded-b-lg bg-paper"
        >
          {current.id === "document" && chat?.doc ? <DocumentView chat={chat} /> : null}
          {current.id === "sources" && chat ? <SourcesView chat={chat} /> : null}
          {current.id === "steps" && chat ? <StepsView chat={chat} /> : null}
          {current.id === "send" && chat?.doc ? <SendView chat={chat} /> : null}
          {current.id === "record" && preview.record ? (
            <RecordView record={preview.record} />
          ) : null}
        </div>
      </aside>
    </>
  );
}
