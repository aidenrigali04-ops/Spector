"use client";

import { TEMPLATE_CATEGORIES, TEMPLATE_CATEGORY_LABELS, type TemplateCategory } from "@spector/core/docs";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { approveTemplate, removeTemplate } from "@/app/(paper)/(app)/docs/actions";
import type { HomeTemplate } from "@/server/docs/queries";
import { useShell } from "../shell/shell-context";
import { Dialog, Segmented } from "../ui";
import { PageThumb } from "./page-thumb";
import { SOURCE_LABEL, TemplateTile } from "./template-strip";

/*
 * Template gallery: every template a document can start from, by category, the firm's own first, then Spector's.
 * Picking one closes the gallery and asks where to file the new document. A firm template waiting for an admin
 * says so; an admin approves it here, and its maker or an admin removes a firm template.
 */

const SECTIONS: { source: HomeTemplate["source"]; title: string }[] = [
  { source: "firm", title: "From your firm" },
  { source: "spector", title: "From Spector" },
];

type Shown = "all" | TemplateCategory;

export function TemplateGallery({
  open,
  onOpenChange,
  templates,
  mayApprove,
  onPick,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: HomeTemplate[];
  /** Owners and admins approve waiting templates and remove any of the firm's. */
  mayApprove: boolean;
  onPick: (template: HomeTemplate) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [shown, setShown] = useState<Shown>("all");
  // Only the categories that have a template, so a filter never shows an empty gallery.
  const categories = TEMPLATE_CATEGORIES.filter((c) => templates.some((t) => t.category === c));
  const inView = shown === "all" ? templates : templates.filter((t) => t.category === shown);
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
        {categories.length > 1 ? (
          <Segmented<Shown>
            aria-label="Category"
            size="sm"
            value={shown}
            onValueChange={setShown}
            options={[
              { value: "all", label: "All" },
              ...categories.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] })),
            ]}
          />
        ) : null}
        {SECTIONS.map(({ source, title }) => {
          const list = inView.filter((t) => t.source === source);
          return list.length ? (
            <Section key={source} title={title} templates={list} mayApprove={mayApprove} onPick={onPick} />
          ) : null;
        })}
        {templates.length ? null : <p className="text-sm text-muted">There are no templates yet.</p>}
      </div>
    </Dialog>
  );
}

function Section({
  title,
  templates,
  mayApprove,
  onPick,
}: {
  title: string;
  templates: HomeTemplate[];
  mayApprove: boolean;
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
          <li key={t.id} className="flex flex-col gap-1">
            <TemplateTile
              name={t.name}
              source={
                t.status === "pending"
                  ? "Waiting for approval"
                  : `${SOURCE_LABEL[t.source]} · ${TEMPLATE_CATEGORY_LABELS[t.category]}`
              }
              description={t.description || undefined}
              thumb={<PageThumb lines={t.preview} />}
              onClick={() => onPick(t)}
            />
            {t.source === "firm" ? <TemplateActions template={t} mayApprove={mayApprove} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Approve (an admin, for one waiting) and Remove (its maker or an admin), under a firm template. */
function TemplateActions({ template, mayApprove }: { template: HomeTemplate; mayApprove: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, setBusy] = useState(false);
  // Remove asks once more: a template that's gone can't be put back.
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  const approve = mayApprove && template.status === "pending";
  const remove = mayApprove || template.mine;
  if (!approve && !remove) return null;

  const run = async (what: "approve" | "remove") => {
    setBusy(true);
    let result: { ok: true } | { error: string };
    try {
      result = what === "approve" ? await approveTemplate(template.id) : await removeTemplate(template.id);
    } catch {
      result = { error: "failed" };
    }
    setBusy(false);
    setConfirming(false);
    if ("ok" in result) {
      notify(what === "approve" ? `Approved “${template.name}”` : `Removed “${template.name}”`);
      router.refresh();
    } else
      notify(
        result.error === "missing"
          ? "That template isn't there any more."
          : `Couldn't ${what} the template. Try again.`,
        { tone: "danger" },
      );
  };

  const link = "rounded-sm text-xs font-medium underline-offset-2 hover:underline disabled:opacity-50";
  return (
    <div className="flex gap-3">
      {approve ? (
        <button
          type="button"
          className={`${link} text-cta-ink`}
          disabled={busy}
          aria-label={`Approve ${template.name}`}
          onClick={() => void run("approve")}
        >
          Approve
        </button>
      ) : null}
      {remove ? (
        <button
          type="button"
          className={`${link} ${confirming ? "text-danger" : "text-ink-2"}`}
          disabled={busy}
          aria-label={confirming ? `Remove for good? ${template.name}` : `Remove ${template.name}`}
          onClick={() => (confirming ? void run("remove") : setConfirming(true))}
        >
          {confirming ? "Remove for good?" : "Remove"}
        </button>
      ) : null}
    </div>
  );
}
