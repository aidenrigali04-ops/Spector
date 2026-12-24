"use client";

import { ChevronDown, ChevronUp, LayoutTemplate, Plus, Sparkles } from "lucide-react";
import { useId } from "react";
import type { HomeTemplate } from "@/server/docs/queries";
import { usePersistentState } from "@/lib/use-persistent-state";
import { Button, IconButton } from "../ui";
import { PageThumb } from "./page-thumb";

/*
 * "Start a new document", as Google Docs' strip: Blank document, Draft with AI and the templates the
 * firm uses most, each a page you can see the start of, labeled Firm or Spector. Template gallery
 * shows them all. The strip folds away, and stays folded for that person on this device.
 */

/** How many templates the strip shows after Blank document and Draft with AI. */
const STRIP_TEMPLATES = 5;

export const SOURCE_LABEL: Record<HomeTemplate["source"], string> = {
  firm: "Firm",
  spector: "Spector",
};

export function TemplateStrip({
  viewerId,
  templates,
  onBlank,
  onDraft,
  onTemplate,
  onGallery,
}: {
  viewerId: string;
  templates: HomeTemplate[];
  onBlank: () => void;
  onDraft: () => void;
  onTemplate: (template: HomeTemplate) => void;
  onGallery: () => void;
}) {
  const [shown, setShown] = usePersistentState(`spector:docs:templates:${viewerId}`, "shown");
  const open = shown !== "hidden";
  const heading = useId();
  const tiles = useId();
  return (
    <section aria-labelledby={heading} className="border-b border-line bg-surface">
      <div className="mx-auto w-full max-w-[1040px] px-4 pt-3.5 pb-5 md:px-6">
        <div className="flex min-h-8 items-center gap-1">
          <h2 id={heading} className="mr-auto text-[15px] font-medium text-ink">
            Start a new document
          </h2>
          {open ? null : (
            <Button size="sm" variant="ghost" onClick={onBlank}>
              <Plus aria-hidden />
              Blank document
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onGallery}>
            <LayoutTemplate aria-hidden />
            Template gallery
          </Button>
          <IconButton
            size="sm"
            label={open ? "Hide templates" : "Show templates"}
            aria-expanded={open}
            aria-controls={tiles}
            onClick={() => setShown(open ? "hidden" : "shown")}
          >
            {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
          </IconButton>
        </div>
        <ul
          id={tiles}
          hidden={!open}
          className="scroll-quiet -mx-1 mt-3 flex gap-4 overflow-x-auto px-1 pt-1 pb-1"
        >
          <li className="shrink-0">
            <TemplateTile name="Blank document" thumb={<BlankThumb />} onClick={onBlank} />
          </li>
          <li className="shrink-0">
            <TemplateTile name="Draft with AI" thumb={<DraftThumb />} onClick={onDraft} />
          </li>
          {templates.slice(0, STRIP_TEMPLATES).map((t) => (
            <li key={t.id} className="shrink-0">
              <TemplateTile
                name={t.name}
                source={SOURCE_LABEL[t.source]}
                thumb={<PageThumb lines={t.preview} />}
                onClick={() => onTemplate(t)}
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** A page to start from: its thumbnail, its name, and where it's from. */
export function TemplateTile({
  name,
  source,
  description,
  thumb,
  onClick,
}: {
  name: string;
  source?: string;
  /** What it's for, shown when it's pointed at. */
  description?: string;
  thumb: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={description}
      onClick={onClick}
      className="group/tile flex w-[124px] flex-col rounded-md text-left outline-offset-4"
    >
      <span
        aria-hidden
        className="block h-[160px] w-full overflow-hidden rounded-md border border-line-strong bg-paper transition-[border-color,box-shadow] duration-[var(--dur-fast)] group-hover/tile:border-cta group-hover/tile:shadow-raise"
      >
        {thumb}
      </span>
      <span className="mt-2 block truncate text-sm font-medium text-ink">{name}</span>
      {source ? <span className="block text-xs text-muted">{source}</span> : null}
    </button>
  );
}

function BlankThumb() {
  return (
    <span className="flex h-full items-center justify-center">
      <Plus className="size-12 text-cta" strokeWidth={1.25} />
    </span>
  );
}

function DraftThumb() {
  return (
    <span className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-cta-soft to-paper">
      <Sparkles className="size-10 text-cta" strokeWidth={1.25} />
    </span>
  );
}
