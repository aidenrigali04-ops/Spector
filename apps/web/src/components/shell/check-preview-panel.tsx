"use client";

import { Button, FOCUS_RING, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { X } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { PREVIEW_TABS, type PreviewTab } from "./preview-state";

/** What each tab shows. A tab left undefined shows its empty state. */
export interface PreviewContent {
  /** The brief's text with each citation marked by its status (U5). */
  document?: ReactNode;
  /** The passage Spector compared, per citation (U5). */
  sources?: ReactNode;
  /** The run's timeline (U5; for now the plain list in RunSteps). */
  steps?: ReactNode;
}

export const PREVIEW_EMPTY: Readonly<Record<PreviewTab, string>> = {
  document: "The brief you check appears here.",
  sources: "Pick a citation to see the passage Spector compared.",
  steps: "Steps appear here while a check runs.",
};

/** Focus target when the person opens the preview. */
export const PREVIEW_TITLE_SELECTOR = "[data-preview-title]";
/**
 * A better focus target inside the open tab, when there is one (the citation the person picked in the
 * Sources tab). Opening the preview focuses it instead of the title.
 */
export const PREVIEW_FOCUS_SELECTOR = "[data-preview-focus]";

function Empty({ children }: { children: string }) {
  return <p className="max-w-prose text-sm text-muted">{children}</p>;
}

/**
 * The preview's contents: a heading, a "Close preview" button and the Document, Sources and Steps tabs
 * (WAI-ARIA tabs: arrow keys move between tabs). `inSheet` renders the heading and close button as the
 * sheet's title and close, for the phone layout.
 */
export function PreviewPanel({
  tab,
  onTabChange,
  onClose,
  content,
  inSheet = false,
}: {
  tab: PreviewTab;
  onTabChange: (tab: PreviewTab) => void;
  onClose: () => void;
  content: PreviewContent;
  inSheet?: boolean;
}) {
  const closeButton = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Close preview"
      onClick={inSheet ? undefined : onClose}
      className="text-muted"
    >
      <X aria-hidden />
    </Button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 24px sides: the heading, the tabs and the tab content share one left edge. */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line pr-4 pl-6">
        {inSheet ? (
          <RadixDialog.Title
            data-preview-title
            tabIndex={-1}
            className={cn("rounded-md text-sm font-medium text-muted", FOCUS_RING)}
          >
            Preview
          </RadixDialog.Title>
        ) : (
          <h2
            data-preview-title
            tabIndex={-1}
            className={cn("rounded-md text-sm font-medium text-muted", FOCUS_RING)}
          >
            Preview
          </h2>
        )}
        {inSheet ? <RadixDialog.Close asChild>{closeButton}</RadixDialog.Close> : closeButton}
      </div>
      <Tabs
        value={tab}
        onValueChange={onTabChange}
        tabs={PREVIEW_TABS.map((t) => ({ value: t.value, label: t.label }))}
        aria-label="Preview"
        className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:mx-6 [&>[role=tablist]]:mt-2"
      >
        {PREVIEW_TABS.map((t) => (
          <TabPanel
            key={t.value}
            value={t.value}
            className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-6 text-base focus-visible:outline-offset-[-2px]"
          >
            {content[t.value] ?? <Empty>{PREVIEW_EMPTY[t.value]}</Empty>}
          </TabPanel>
        ))}
      </Tabs>
    </div>
  );
}
