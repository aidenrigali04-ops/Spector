"use client";

import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/scope";
import { cn } from "@/lib/cn";
import { SheetClose, SheetTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

function Empty({ children }: { children: string }) {
  return <p className="max-w-[36ch] pt-2 text-sm leading-6 text-muted-foreground">{children}</p>;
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
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 pr-2 pl-4">
        {inSheet ? (
          <SheetTitle data-preview-title tabIndex={-1} className={cn("rounded-[6px] text-base", FOCUS_RING)}>
            Preview
          </SheetTitle>
        ) : (
          <h2 data-preview-title tabIndex={-1} className={cn("rounded-[6px] text-base font-medium tracking-headline", FOCUS_RING)}>
            Preview
          </h2>
        )}
        {inSheet ? <SheetClose asChild>{closeButton}</SheetClose> : closeButton}
      </div>
      <Tabs value={tab} onValueChange={(v) => onTabChange(v as PreviewTab)} className="min-h-0 flex-1 gap-0">
        <div className="px-4 pb-3">
          <TabsList aria-label="Preview">
            {PREVIEW_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {PREVIEW_TABS.map((t) => (
          <TabsContent key={t.value} value={t.value} className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 focus-visible:outline-offset-[-2px]">
            {content[t.value] ?? <Empty>{PREVIEW_EMPTY[t.value]}</Empty>}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
