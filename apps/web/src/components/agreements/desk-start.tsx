"use client";

import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { TemplateTile } from "../docs/template-strip";
import { Button, buttonClass, IconButton } from "../ui";
import { AgreementThumb } from "./agreement-thumb";
import { BLANK } from "./blank";

/*
 * "Start an agreement": a blank page, then the templates the firm uses most, each a page you can see the start of. The strip folds away, and stays folded for that person on this device, as Docs' does.
 */

/** How many templates the strip shows after Blank. */
const STRIP = 8;

export function StartAnAgreement({ viewerId, templates, onStart }: { viewerId: string; templates: AgreementTemplate[]; onStart: (t: AgreementTemplate | null) => void }) {
  const [shown, setShown] = usePersistentState(`spector:agreements:templates:${viewerId}`, "shown");
  const open = shown !== "hidden";
  const heading = useId();
  const tiles = useId();
  return (
    <section aria-labelledby={heading}>
      <div className="flex min-h-8 flex-wrap items-center gap-x-1 gap-y-0.5">
        <h2 id={heading} className="mr-auto text-[15px] font-semibold text-ink">
          Start an agreement
        </h2>
        {open ? null : (
          <Button size="sm" variant="ghost" onClick={() => onStart(null)}>
            <Plus aria-hidden />
            New agreement
          </Button>
        )}
        <Link href="/agreements/templates" className={buttonClass("ghost", "sm")}>
          <span className="max-sm:hidden">All templates</span>
          <span className="sm:hidden">Templates</span>
        </Link>
        <Link href="/agreements/clauses" className={buttonClass("ghost", "sm")}>
          <span className="max-sm:hidden">Clause library</span>
          <span className="sm:hidden">Clauses</span>
        </Link>
        <IconButton size="sm" label={open ? "Hide templates" : "Show templates"} aria-expanded={open} aria-controls={tiles} onClick={() => setShown(open ? "hidden" : "shown")}>
          {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
        </IconButton>
      </div>
      <ul id={tiles} hidden={!open} className="scroll-quiet -mx-1 mt-2 flex gap-4 overflow-x-auto px-1 pt-1 pb-2">
        <li className="shrink-0">
          <TemplateTile
            name="Blank"
            thumb={
              <span className="flex h-full items-center justify-center">
                <Plus className="size-10 text-cta" strokeWidth={1.25} />
              </span>
            }
            onClick={() => onStart(BLANK)}
          />
        </li>
        {templates.slice(0, STRIP).map((t) => (
          <li key={t.id} className="shrink-0" title={t.description || undefined}>
            <TemplateTile
              name={t.name}
              source={t.source === "firm" ? "Firm" : undefined}
              thumb={
                <AgreementThumb
                  lines={t.preview.map((text, i) => ({ heading: i === 0, text }))}
                  parties={t.roles.map((r, i) => ({ key: r.key, color: i, signed: false }))}
                />
              }
              onClick={() => onStart(t)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
