"use client";

import { TEMPLATE_CATEGORIES, TEMPLATE_CATEGORY_LABELS } from "@spector/core/agreements";
import { ArrowLeft, FileText, Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { SpectorMark } from "../brand/logos";
import type { PickedClient } from "../docs/client-combobox";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, DialogClose, Field, Input, pillClasses, Skeleton } from "../ui";
import { BLANK } from "./blank";
import { DESCRIBE_IT, DescribeAgreement } from "./describe-agreement";
import { FiledUnder, PICK_A_CLIENT, SignsForClient, signsForClient, useFiledFor, type StartedFrom } from "./filed-for";

/*
 * New agreement, as PandaDoc's "Create new document": pick a template from the gallery (search and categories) or a
 * blank page, then say whose it is: the client, one of its matters (or none) and the person who signs for them. Spector fills
 * the client, matter, firm, lawyer and date from the record, and opens the draft. Or they say what they need, and Spector
 * finds the template (describe-agreement.tsx).
 */

const CATEGORIES = [{ value: "all", label: "All" }, ...TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] }))];

/** "Mutual NDA" inside a sentence: "mutual NDA". What's written in capitals stays in them. */
const inSentence = (name: string) => name.replace(/\S+/g, (w) => (w === w.toUpperCase() ? w : w.toLowerCase()));

export function NewAgreementDialog({
  open,
  onOpenChange,
  templates,
  initialTemplate,
  initialClient,
  initialMatter,
  initialSigner,
  describes = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null while they load: the gallery holds their places, so the dialog opens at once. */
  templates: AgreementTemplate[] | null;
  initialTemplate: AgreementTemplate | null;
  /** Started from a client's record: filed under it. */
  initialClient?: PickedClient | null;
  /** Started from a matter's record: filed on it (its client is `initialClient`). */
  initialMatter?: string | null;
  /** Started for someone: they sign for the client, when they can. */
  initialSigner?: string | null;
  /** One can be described in words, for Spector to find the template ("agreements-draft"). */
  describes?: boolean;
}) {
  const [template, setTemplate] = useState<AgreementTemplate | null>(initialTemplate);
  const [describing, setDescribing] = useState(false);
  const [shownFor, setShownFor] = useState(open);
  if (open !== shownFor) {
    setShownFor(open);
    if (open) {
      setTemplate(initialTemplate);
      setDescribing(false);
    }
  }
  const from: StartedFrom = { initialClient: initialClient ?? null, initialMatter: initialMatter ?? null, initialSigner: initialSigner ?? null };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width={template ? 560 : describing ? 620 : 920}
      title={template ? `New ${inSentence(template.name)}` : "New agreement"}
      description={template ? "Say whose agreement it is. The record fills in the rest." : describing ? "Spector finds the closest of your templates, and lists what it lacks." : `${initialClient ? `For ${initialClient.name}. ` : ""}Start from a template, or a blank page.`}
    >
      {template ? (
        <Filing key={template.id} template={template} {...from} onBack={() => setTemplate(null)} />
      ) : templates && describing ? (
        <DescribeAgreement templates={templates} {...from} onBack={() => setDescribing(false)} />
      ) : templates ? (
        <Gallery templates={templates} onPick={setTemplate} onDescribe={describes ? () => setDescribing(true) : undefined} />
      ) : (
        <GalleryLoading />
      )}
    </Dialog>
  );
}

/** The gallery's place while the templates load: cards the size of theirs, and a word for a screen reader. */
function GalleryLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4 px-5 pb-5">
      <p role="status" className="sr-only">
        Loading templates…
      </p>
      <Skeleton className="h-8 w-full max-w-[420px]" />
      <ul aria-hidden className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, n) => (
          <li key={n} className="flex flex-col overflow-hidden rounded-md border border-line bg-card">
            <Skeleton className="h-36 rounded-none" />
            <div className="flex flex-col gap-2 border-t border-line p-3">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-24" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Gallery({ templates, onPick, onDescribe }: { templates: AgreementTemplate[]; onPick: (t: AgreementTemplate) => void; onDescribe?: () => void }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const words = q.trim().toLowerCase();
  // First, as PandaDoc's gallery has it, until a search or a category asks for something else.
  const blank = category === "all" && "blank page".includes(words);
  const shown = templates.filter(
    (t) =>
      (category === "all" || t.category === category) &&
      (!words || `${t.name} ${t.description}`.toLowerCase().includes(words)),
  );
  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      {onDescribe ? (
        <button
          type="button"
          onClick={onDescribe}
          className="flex w-full items-center gap-3 rounded-md border border-line bg-card px-3 py-2.5 text-left transition-colors hover:border-cta focus-visible:border-cta"
        >
          <SpectorMark size={20} />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-ink">{DESCRIBE_IT}</span>
            <span className="block text-xs text-muted">Say what you need. Spector finds the closest template, and lists what it lacks.</span>
          </span>
        </button>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
          <Input
            type="search"
            aria-label="Search templates"
            placeholder="Search templates"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-8"
            autoFocus
          />
        </div>
        <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={category === c.value}
              className={pillClasses({ selected: category === c.value })}
              onClick={() => setCategory(c.value)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 && !blank ? (
        <p className="py-10 text-center text-sm text-muted">No template matches “{q}”.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(blank ? [BLANK, ...shown] : shown).map((t) => (
            <li key={t.id} className="flex">
              <button
                type="button"
                onClick={() => onPick(t)}
                className="group flex w-full flex-col overflow-hidden rounded-md border border-line bg-card text-left transition-colors hover:border-cta focus-visible:border-cta"
              >
                {t === BLANK ? (
                  <span aria-hidden className="flex h-36 w-full items-center justify-center bg-desk">
                    <Plus className="size-10 text-cta" strokeWidth={1.25} />
                  </span>
                ) : (
                  <TemplateThumb preview={t.preview} />
                )}
                <div className="flex w-full flex-1 flex-col gap-1 border-t border-line p-3">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                    <FileText aria-hidden className="size-4 text-cta" />
                    {t === BLANK ? "Blank" : t.name}
                  </span>
                  <span className="line-clamp-2 text-xs text-muted">{t.description}</span>
                  <span className="mt-1 text-[11px] text-faint">
                    Signed by {t.roles.map((r) => r.label.toLowerCase()).join(" and ")}
                    {t.source === "spector" && t !== BLANK ? " · Spector" : ""}
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A template's first lines, drawn as a small page on the desk. */
export function TemplateThumb({ preview }: { preview: string[] }) {
  return (
    <div aria-hidden className="h-36 overflow-hidden bg-desk px-6 pt-4">
      <div className="h-full rounded-t-sm bg-paper px-4 pt-3 shadow-[0_1px_3px_rgb(14_20_34/0.12)]">
        <p className="truncate text-[9px] font-semibold text-ink">{preview[0]}</p>
        {preview.slice(1).map((line, i) => (
          <p key={i} className="mt-1 line-clamp-2 text-[7px] leading-[1.35] text-muted">
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

function Filing({ template, onBack, ...from }: StartedFrom & { template: AgreementTemplate; onBack: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const filed = useFiledFor(from);
  const { client, matter, contact, data } = filed;
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, startCreating] = useTransition();
  const suggested = filed.whose ? `${template.name} · ${filed.whose}` : template.name;

  const create = () => {
    if (!client) {
      setError(PICK_A_CLIENT);
      return;
    }
    setError(null);
    startCreating(async () => {
      const r = await agreementAction("create_agreement", {
        template_id: template.id === BLANK.id ? null : template.id,
        client_id: client.id,
        matter_id: matter || null,
        title: title.trim() || undefined,
        contact_person_id: contact || undefined,
      });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      const { agreement_id } = r.data as { agreement_id: string };
      notify(`Created “${title.trim() || suggested}”`);
      router.push(`/agreements/${agreement_id}`);
    });
  };

  return (
    <form
      className="flex flex-col gap-4 px-5 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
    >
      <FiledUnder filed={filed} error={error && !client ? error : undefined} autoFocus />

      {data ? (
        <>
          {signsForClient(template.roles) ? <SignsForClient filed={filed} /> : null}

          <Field label="Name">
            {({ id }) => <Input id={id} value={title} placeholder={suggested} onChange={(e) => setTitle(e.target.value)} maxLength={200} />}
          </Field>
        </>
      ) : null}

      {error && client ? <Callout tone="danger">{error}</Callout> : null}

      <div className="mt-1 flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden />
          Templates
        </Button>
        <div className="flex gap-2">
          <DialogClose asChild>
            <Button type="button">Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={creating} disabled={!data}>
            Create agreement
          </Button>
        </div>
      </div>
    </form>
  );
}
