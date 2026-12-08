"use client";

import { useId } from "react";
import type { HomeTemplate } from "@/server/docs/queries";
import { Dialog } from "../ui";
import { PageThumb } from "./page-thumb";
import { SOURCE_LABEL, TemplateTile } from "./template-strip";

/*
 * Template gallery: every template a document can start from, the firm's own first, then Spector's.
 * Picking one closes the gallery and asks where to file the new document.
 */

const SECTIONS: { source: HomeTemplate["source"]; title: string }[] = [
  { source: "firm", title: "From your firm" },
  { source: "spector", title: "From Spector" },
];

export function TemplateGallery({
  open,
  onOpenChange,
  templates,
  onPick,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: HomeTemplate[];
  onPick: (template: HomeTemplate) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Template gallery"
      description="Start a document from one of these. You'll choose where to file it next."
      width={760}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className="flex flex-col gap-6">
        {SECTIONS.map(({ source, title }) => {
          const list = templates.filter((t) => t.source === source);
          return list.length ? (
            <Section key={source} title={title} templates={list} onPick={onPick} />
          ) : null;
        })}
        {templates.length ? null : (
          <p className="text-sm text-muted">There are no templates yet.</p>
        )}
      </div>
    </Dialog>
  );
}

function Section({
  title,
  templates,
  onPick,
}: {
  title: string;
  templates: HomeTemplate[];
  onPick: (template: HomeTemplate) => void;
}) {
  const heading = useId();
  return (
    <section aria-labelledby={heading}>
      <h3 id={heading} className="text-sm font-medium text-ink">
        {title}
      </h3>
      <ul className="mt-3 grid grid-cols-[repeat(auto-fill,124px)] justify-between gap-x-4 gap-y-5">
        {templates.map((t) => (
          <li key={t.id}>
            <TemplateTile
              name={t.name}
              source={SOURCE_LABEL[t.source]}
              thumb={<PageThumb lines={t.preview} />}
              onClick={() => onPick(t)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
