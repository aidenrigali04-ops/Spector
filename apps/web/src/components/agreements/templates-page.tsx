"use client";

import { TEMPLATE_CATEGORIES, TEMPLATE_CATEGORY_LABELS, type TemplateCategory } from "@spector/core/agreements";
import { ChevronLeft, Copy, FilePlus2, FileText, Library, ListChecks, MoreHorizontal, Plus, Search, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { SITE_LINKS } from "../site/links";
import { Button, Callout, Dialog, EmptyState, Field, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Select, Skeleton, Textarea, buttonClass, pillClasses } from "../ui";
import { BulkSendDialog } from "./bulk-send-dialog";
import { NewAgreementDialog, TemplateThumb } from "./new-agreement-dialog";

/*
 * Templates, as PandaDoc's template library: the firm's own first, then Spector's starters. A card opens the
 * template's editor; its menu uses it for a new agreement, duplicates it, or removes one of the firm's.
 */

const CATEGORIES = [{ value: "all", label: "All" }, ...TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] }))];

export function TemplatesPage({ templates, canSend = false, describes = false }: { templates: AgreementTemplate[]; /** The reader is a lawyer, who sends. */ canSend?: boolean; /** A new one can be described in words ("agreements-draft"). */ describes?: boolean }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [using, setUsing] = useState<AgreementTemplate | null>(null);
  const [bulk, setBulk] = useState<AgreementTemplate | null>(null);
  const [making, setMaking] = useState(false);
  const [removing, setRemoving] = useState<AgreementTemplate | null>(null);
  const words = q.trim().toLowerCase();
  const shown = templates.filter(
    (t) => (category === "all" || t.category === category) && (!words || `${t.name} ${t.description}`.toLowerCase().includes(words)),
  );
  const firm = shown.filter((t) => t.source === "firm");
  const starters = shown.filter((t) => t.source === "spector");
  const firmHas = templates.some((t) => t.source === "firm");

  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 pb-12 md:px-8">
        <Link href="/agreements" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Agreements
        </Link>
        <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">Templates</h1>
            <p className="mt-0.5 max-w-[64ch] text-sm text-muted">
              The firm&apos;s own agreements to start from, with who signs them and where. Spector&apos;s starters are below: duplicate one to
              make it yours.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/agreements/onboarding" className={buttonClass("ghost")}>
              <ListChecks aria-hidden />
              After signing
            </Link>
            <Link href="/agreements/clauses" className={buttonClass("secondary")}>
              <Library aria-hidden />
              Clauses
            </Link>
            <Button variant="primary" onClick={() => setMaking(true)}>
              <Plus aria-hidden />
              New template
            </Button>
          </div>
        </header>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-[320px]">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
            <Input type="search" aria-label="Search templates" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
          </div>
          <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => (
              <button key={c.value} type="button" aria-pressed={category === c.value} className={pillClasses({ selected: category === c.value })} onClick={() => setCategory(c.value)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <section aria-labelledby="firm-templates" className="mt-6">
          <h2 id="firm-templates" className="text-sm font-semibold text-ink">
            The firm&apos;s templates
          </h2>
          {firm.length > 0 ? (
            <Cards templates={firm} onUse={setUsing} onBulk={setBulk} onRemove={setRemoving} />
          ) : firmHas ? (
            <p className="mt-3 text-sm text-muted">None of the firm&apos;s templates match.</p>
          ) : (
            <div className="mt-3">
              <EmptyState art={<FilePlus2 aria-hidden className="size-6 text-icon" />} title="No templates of the firm's own yet">
                Make one, save an agreement as a template from its More menu, or duplicate one of Spector&apos;s starters below.
              </EmptyState>
            </div>
          )}
        </section>

        <section aria-labelledby="starter-templates" className="mt-8">
          <h2 id="starter-templates" className="text-sm font-semibold text-ink">
            Spector&apos;s starters
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            Many more, from leases to term sheets, are in the{" "}
            <Link href={SITE_LINKS.templates} className="text-cta-ink underline underline-offset-2 hover:text-ink">
              legal template library
            </Link>
            .
          </p>
          {starters.length > 0 ? (
            <Cards templates={starters} onUse={setUsing} onBulk={setBulk} onRemove={setRemoving} />
          ) : (
            <p className="mt-3 text-sm text-muted">No starter matches.</p>
          )}
        </section>
      </div>
      <NewAgreementDialog open={using !== null} onOpenChange={(o) => !o && setUsing(null)} templates={templates} initialTemplate={using} describes={describes} />
      {bulk ? <BulkSendDialog template={bulk} canSend={canSend} onClose={() => setBulk(null)} /> : null}
      {making ? <NewTemplateDialog onClose={() => setMaking(false)} /> : null}
      {removing ? <RemoveTemplateDialog template={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

function Cards({
  templates,
  onUse,
  onBulk,
  onRemove,
}: {
  templates: AgreementTemplate[];
  onUse: (t: AgreementTemplate) => void;
  onBulk: (t: AgreementTemplate) => void;
  onRemove: (t: AgreementTemplate) => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const duplicate = async (t: AgreementTemplate) => {
    const r = await agreementAction("duplicate_agreement_template", { template_id: t.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made the firm a copy of “${t.name}”`);
    router.push(`/agreements/templates/${(r.data as { template_id: string }).template_id}`);
  };
  return (
    <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {templates.map((t) => (
        <li key={t.id} className="group relative">
          <Link
            href={`/agreements/templates/${t.id}`}
            className="flex w-full flex-col overflow-hidden rounded-md border border-line bg-card text-left transition-colors hover:border-cta focus-visible:border-cta"
          >
            <TemplateThumb preview={t.preview} />
            <div className="flex flex-col gap-1 border-t border-line p-3 pr-10">
              <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <FileText aria-hidden className="size-4 shrink-0 text-cta" />
                <span className="truncate">{t.name}</span>
              </span>
              <span className="line-clamp-2 min-h-8 text-xs text-muted">{t.description}</span>
              <span className="mt-1 text-[11px] text-faint">
                {TEMPLATE_CATEGORY_LABELS[t.category as TemplateCategory] ?? t.category} · Signed by {t.roles.map((r) => r.label.toLowerCase()).join(" and ")}
              </span>
            </div>
          </Link>
          <div className="absolute right-2 bottom-2">
            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={`More for ${t.name}`} className="px-1.5">
                  <MoreHorizontal aria-hidden />
                </Button>
              </MenuTrigger>
              <MenuContent align="end" className="min-w-52">
                <MenuItem onSelect={() => onUse(t)}>
                  <FilePlus2 aria-hidden />
                  Use for a new agreement
                </MenuItem>
                <MenuItem onSelect={() => onBulk(t)}>
                  <Users aria-hidden />
                  Send to several clients
                </MenuItem>
                <MenuItem onSelect={() => void duplicate(t)}>
                  <Copy aria-hidden />
                  {t.source === "spector" ? "Duplicate to edit" : "Duplicate"}
                </MenuItem>
                {t.source === "firm" ? (
                  <>
                    <MenuSeparator />
                    <MenuItem onSelect={() => onRemove(t)} destructive>
                      <Trash2 aria-hidden />
                      Delete
                    </MenuItem>
                  </>
                ) : null}
              </MenuContent>
            </Menu>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A new template: its name and kind; the text and its parties are written on the template's page. */
function NewTemplateDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<TemplateCategory>("engagement");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const make = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("create_agreement_template", {
        name,
        category,
        description,
        roles: [{ key: "client", label: "Client", kind: "signer" }],
        markup: `# ${name.trim()}`,
      });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      router.push(`/agreements/templates/${(r.data as { template_id: string }).template_id}`);
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title="New template"
      description="Name it here; write its text and say who signs it on the next page."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={make} loading={busy} disabled={!name.trim()}>
            Make template
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) make();
        }}
      >
        <Field label="Name" error={error ?? undefined}>
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Engagement letter: litigation" autoFocus />
          )}
        </Field>
        <Field label="Category">
          {({ id }) => (
            <Select
              id={id}
              value={category}
              onValueChange={(v) => setCategory(v as TemplateCategory)}
              options={TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] }))}
            />
          )}
        </Field>
        <Field label="Description" optional hint="Shown on its card, to tell it from the others.">
          {({ id, describedBy }) => (
            <Textarea id={id} aria-describedby={describedBy} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** Deleting a template is for good, but what was made from it stays: say both. */
export function RemoveTemplateDialog({ template, onClose, onRemoved }: { template: { id: string; name: string }; onClose: () => void; onRemoved?: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const remove = () =>
    start(async () => {
      setError(null);
      const r = await agreementAction("delete_agreement_template", { template_id: template.id });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      notify(`Deleted the template “${template.name}”`);
      onClose();
      if (onRemoved) onRemoved();
      else router.refresh();
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose();
      }}
      title={`Delete “${template.name}”?`}
      description="It leaves the firm's templates for good. Agreements already made from it don't change."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={remove} loading={busy}>
            Delete template
          </Button>
        </>
      }
    >
      {error ? (
        <Callout tone="danger" title="Not deleted">
          {error}
        </Callout>
      ) : null}
    </Dialog>
  );
}

export function TemplatesPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 md:px-8" role="status" aria-busy aria-label="Loading templates">
      <Skeleton className="h-7 w-40" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-52 w-full" />
        ))}
      </div>
    </div>
  );
}
