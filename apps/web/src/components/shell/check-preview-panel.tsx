"use client";

import { Button } from "@/components/ui-classic/button";
import { FOCUS_RING } from "@/components/ui-classic/scope";
import { cn } from "@/lib/cn";
import { SheetClose, SheetTitle } from "@/components/ui-classic/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui-classic/tabs";
import { X } from "lucide-react";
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
  return <p className="max-w-prose text-small text-muted-foreground">{children}</p>;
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
    <Button variant="ghost" size="icon" aria-label="Close preview" onClick={inSheet ? undefined : onClose} className="text-muted-foreground">
      <X aria-hidden />
    </Button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 24px sides: the heading, the tabs and the tab content share one left edge. */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border pr-4 pl-6">
        {inSheet ? (
          <SheetTitle data-preview-title tabIndex={-1} className={cn("rounded-control text-small font-medium tracking-normal text-muted-foreground", FOCUS_RING)}>
            Preview
          </SheetTitle>
        ) : (
          <h2 data-preview-title tabIndex={-1} className={cn("rounded-control text-small font-medium text-muted-foreground", FOCUS_RING)}>
            Preview
          </h2>
        )}
        {inSheet ? <SheetClose asChild>{closeButton}</SheetClose> : closeButton}
      </div>
      <Tabs value={tab} onValueChange={(v) => onTabChange(v as PreviewTab)} className="min-h-0 flex-1 gap-0">
        <div className="px-6 pt-4 pb-4">
          <TabsList aria-label="Preview">
            {PREVIEW_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {PREVIEW_TABS.map((t) => (
          <TabsContent key={t.value} value={t.value} className="min-h-0 flex-1 overflow-y-auto rounded-none px-6 pb-6 text-body focus-visible:outline-offset-[-2px]">
            {content[t.value] ?? <Empty>{PREVIEW_EMPTY[t.value]}</Empty>}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
