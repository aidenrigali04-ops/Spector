"use client";

import { clsx } from "clsx";
import { X, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { RecordIcon } from "../brand/record-icon";
import { useEffect, useRef } from "react";
import { usePersistentState } from "@/lib/use-persistent-state";
import { IconButton } from "../ui";
import { COMPOSER_INPUT } from "./focus-composer";
import { preloadRecordViews, RecordView } from "./preview-views";
import { useShell, type PreviewTab, type RefKind } from "./shell-context";

/** A record's tab says what kind of record it is. */
const RECORD_ICON: Record<RefKind, ComponentType> = {
  client: () => <RecordIcon kind="client" size={14} />,
  person: () => <RecordIcon kind="person" size={14} />,
  matter: () => <RecordIcon kind="matter" size={14} />,
  document: () => <RecordIcon kind="document" size={14} />,
  member: () => <RecordIcon kind="member" size={14} />,
  meeting: () => <RecordIcon kind="meeting" size={14} />,
};

const MIN = 380;
const DEFAULT_SHARE = 0.44;
const MAX_SHARE = 0.6;

interface TabDef {
  id: PreviewTab;
  label: string;
  Icon: LucideIcon | ComponentType;
  closable?: boolean;
}

/**
 * The shell's preview: the record a row or chip opened (a client, person or matter), beside the page.
 *
 * Split view from 1280px (drag the edge or use the arrow keys to resize, double-click to reset),
 * a slide-over on tablets, and a full-screen sheet on phones. Esc closes it.
 */
export function PreviewPanel() {
  const { preview, closePreview, dismissRecord } = useShell();
  const [stored, setStored] = usePersistentState("spector:preview-width", "0");
  const width = Number(stored) || 0;
  const dragging = useRef(false);

  // The previews' code, once the page is idle, so the first open doesn't wait on it.
  useEffect(() => {
    if (typeof window.requestIdleCallback !== "function") {
      const t = window.setTimeout(preloadRecordViews, 2000);
      return () => window.clearTimeout(t);
    }
    const id = window.requestIdleCallback(preloadRecordViews, { timeout: 5000 });
    return () => window.cancelIdleCallback(id);
  }, []);

  useEffect(() => {
    if (!preview.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Esc in the composer belongs to the composer (it closes its menus first).
      if (
        (e.target as HTMLElement | null)?.closest(`${COMPOSER_INPUT}, [role='dialog'], [role='menu']`)
      )
        return;
      closePreview();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview.open, closePreview]);

  if (!preview.open) return null;

  const record = preview.record;
  if (!record) return null;
  const tabs: TabDef[] = [
    { id: "record", label: record.label, Icon: RECORD_ICON[record.kind], closable: true },
  ];
  const current = tabs[0]!;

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

  // Delete closes the record's tab, as in any tab list with a closable tab.
  const onTabKey = (e: React.KeyboardEvent) => {
    if ((e.key === "Delete" || e.key === "Backspace") && current.closable) {
      e.preventDefault();
      dismissRecord();
    }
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
          // Desktops: full height beside the work, a hairline between (full bleed, no gutter).
          "xl:relative xl:inset-auto xl:z-auto xl:w-[var(--preview-w)] xl:max-w-[60vw] xl:min-w-[380px] xl:shrink-0 xl:rounded-none xl:border-l xl:border-line xl:shadow-none xl:animate-none",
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
                    type="button"
                    role="tab"
                    id={`preview-tab-${t.id}`}
                    aria-selected={selected}
                    aria-controls="preview-body"
                    aria-keyshortcuts={t.closable ? "Delete" : undefined}
                    tabIndex={selected ? 0 : -1}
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
                  </button>
                  {t.closable ? (
                    // A tab list holds only tabs, so the close mark is for the pointer; the keyboard closes a tab with Delete.
                    <span
                      aria-hidden
                      title={`Close ${t.label}`}
                      onClick={dismissRecord}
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
          <RecordView record={record} />
        </div>
      </aside>
    </>
  );
}
