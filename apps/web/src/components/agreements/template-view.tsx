"use client";

import {
  RECIPIENT_COLORS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  fieldsIn,
  roleKeyFor,
  roleLabel,
  stampText,
  unnamedParties,
  type PMDoc,
  type TemplateCategory,
  type TemplateRole,
} from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import { ChevronLeft, ChevronUp, CloudOff, Copy, FilePlus2, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { agreementAction, saveTemplateBody } from "@/app/(paper)/(app)/agreements/actions";
import type { TemplateDetail } from "@/server/agreements/library";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Select, Skeleton, TabPanel, Tabs, Textarea, Tip } from "../ui";
import { AgreementBody, type BodyRecipient } from "./agreement-body";
import { useBodySaves, type BodySaveStatus } from "./body-saves";
import { NewAgreementDialog } from "./new-agreement-dialog";
import { PLACEHOLDERS, type Party } from "./parties";
import { SheetHandle } from "./sheet-handle";
import { RemoveTemplateDialog } from "./templates-page";

/*
 * A template's page, as PandaDoc's template editor: the text on its page with the same toolbar and Fields panel as a
 * draft, and beside it the parties who sign it (roles, in signing order) and its details. Each party has its colour
 * from the start, so a field's box says whose it is before anyone is named. Spector's starters are read only:
 * duplicate one to edit it.
 */

const AgreementEditor = dynamic(() => import("./agreement-editor"), { ssr: false, loading: () => <BodyLoading /> });
const DraftToolbar = dynamic(() => import("./draft-tools").then((m) => m.DraftToolbar), { ssr: false, loading: () => <div className="h-8" /> });
const FieldsPanel = dynamic(() => import("./draft-tools").then((m) => m.FieldsPanel), { ssr: false });
const ClausesPanel = dynamic(() => import("./clause-tools").then((m) => m.ClausesPanel), { ssr: false });

type Panel = "fields" | "clauses" | "parties" | "details";

const SAVE_TEXT: Record<BodySaveStatus, string> = {
  saved: "Saved",
  unsaved: "Saving…",
  saving: "Saving…",
  error: "Couldn't save. Trying again…",
  stale: "Not saved",
  locked: "Not saved",
};

type Patch = { name?: string; category?: TemplateCategory; description?: string; roles?: TemplateRole[] };

export function TemplateView({ template: saved, timeZone }: { template: TemplateDetail; timeZone: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const editable = saved.editable;
  const [doc, setDoc] = useState<PMDoc>(saved.content);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState(saved.name);
  const [category, setCategory] = useState(saved.category);
  const [description, setDescription] = useState(saved.description);
  const [roles, setRoles] = useState(saved.roles);
  const [panel, setPanel] = useState<Panel>(editable ? "fields" : "parties");
  // On a narrow screen the panel is a sheet under the page, as a draft's is.
  const [sheet, setSheet] = useState(false);
  const [clauseAsks, setClauseAsks] = useState(0);
  const show = (next: Panel) => {
    setPanel(next);
    setSheet(true);
  };
  const [using, setUsing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const saves = useBodySaves(saved.id, saved.version, saveTemplateBody);
  const { change, flush, settle } = saves;

  const parties = useMemo<Party[]>(() => roles.map((r, i) => ({ role: r.key, label: r.label, color: i })), [roles]);
  const recipients = useMemo<BodyRecipient[]>(
    () => roles.map((r, i) => ({ name: r.label, role_key: r.key, color: i, status: "pending", completed_at: null })),
    [roles],
  );
  const roleLabels = useMemo(() => Object.fromEntries(roles.map((r) => [r.key, r.label])), [roles]);
  const facts = useMemo(() => ({ variables: PLACEHOLDERS, recipients, roleLabels }), [recipients, roleLabels]);
  const unnamed = useMemo(() => unnamedParties(roles, doc), [roles, doc]);
  const fieldCount = useMemo(() => fieldsIn(doc).length, [doc]);

  // ⌘S saves now, as in a draft.
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void flush();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editable, flush]);

  /** A change to the details or parties; false (and a toast) when it's refused. */
  const update = async (patch: Patch): Promise<boolean> => {
    // The database checks the parties against the saved text, so the text goes in first.
    if (patch.roles && !(await settle())) {
      notify("The latest text isn't saved yet. Try again in a moment.");
      return false;
    }
    const r = await agreementAction("update_agreement_template", { template_id: saved.id, ...patch });
    if (!r.ok) notify(r.message);
    return r.ok;
  };
  const saveRoles = async (next: TemplateRole[]) => {
    const before = roles;
    setRoles(next);
    if (!(await update({ roles: next }))) setRoles(before);
  };

  const duplicate = async () => {
    // The copy is of the saved text, so what's still being saved goes in first.
    if (editable && !(await settle())) {
      notify("The latest text isn't saved yet. Try again in a moment.");
      return;
    }
    const r = await agreementAction("duplicate_agreement_template", { template_id: saved.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made the firm a copy of “${name}”`);
    router.push(`/agreements/templates/${(r.data as { template_id: string }).template_id}`);
  };
  const use = async () => {
    if (editable && !(await settle())) {
      notify("The latest text isn't saved yet, so it can't be used. Try again in a moment.");
      return;
    }
    setUsing(true);
  };
  const listed: AgreementTemplate = {
    id: saved.id,
    name,
    category,
    description,
    roles,
    source: saved.source,
    updated_at: saved.updated_at,
    updated_by_name: saved.updated_by_name,
    preview: [],
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-paper px-4 py-2.5 md:px-6">
        <Link href="/agreements/templates" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Templates
        </Link>
        <span aria-hidden className="h-5 w-px bg-line" />
        <TemplateName
          name={name}
          editable={editable}
          onSave={async (next) => {
            if (!(await update({ name: next }))) return false;
            setName(next);
            return true;
          }}
        />
        {editable ? <SaveState status={saves.status} /> : <Badge tone="blue">Spector starter</Badge>}
        <div className="ml-auto flex items-center gap-2">
          {editable ? null : (
            <Button variant="secondary" onClick={duplicate}>
              <Copy aria-hidden />
              Duplicate to edit
            </Button>
          )}
          <Button variant="primary" onClick={use}>
            <FilePlus2 aria-hidden />
            Use template
          </Button>
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" aria-label="More actions" className="px-2">
                <MoreHorizontal aria-hidden />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" className="min-w-48">
              <MenuItem onSelect={duplicate}>
                <Copy aria-hidden />
                Duplicate
              </MenuItem>
              {editable ? (
                <>
                  <MenuSeparator />
                  <MenuItem onSelect={() => setRemoving(true)} destructive>
                    <Trash2 aria-hidden />
                    Delete
                  </MenuItem>
                </>
              ) : null}
            </MenuContent>
          </Menu>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="@container/desk scroll-quiet min-h-0 flex-1 overflow-y-auto bg-desk px-3 py-6 md:px-8">
          {editable ? (
            <div className="@container/tools sticky top-0 z-20 mx-auto mb-3 flex max-w-[816px] items-center gap-2 rounded-md border border-line bg-paper/95 px-2 py-1.5 shadow-[0_1px_2px_rgb(14_20_34/0.06)] backdrop-blur">
              <DraftToolbar
                editor={editor}
                onClauses={() => {
                  show("clauses");
                  setClauseAsks((n) => n + 1);
                }}
              />
            </div>
          ) : (
            <div className="mx-auto mb-3 max-w-[816px]">
              <Callout tone="info" title="One of Spector's starters">
                Use it as it is, or duplicate it to make the firm&apos;s own copy to change.
              </Callout>
            </div>
          )}
          {saves.status === "stale" || saves.status === "locked" ? (
            <div className="mx-auto mb-3 max-w-[816px]">
              <Callout tone="warn" title={saves.status === "stale" ? "Someone else changed this template" : "This template can't be changed now"}>
                {saves.status === "stale" ? "Reload to see their text; yours is still here to copy." : "It may have been deleted. Reload to check."}{" "}
                <button type="button" className="font-medium underline underline-offset-2" onClick={() => window.location.reload()}>
                  Reload
                </button>
              </Callout>
            </div>
          ) : null}
          <article
            data-page
            aria-label={name}
            className="mx-auto max-w-[816px] rounded-sm bg-paper px-6 py-10 shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] @min-[480px]/desk:px-12 @min-[640px]/desk:px-[72px] @min-[640px]/desk:py-[64px]"
          >
            {editable ? (
              <AgreementEditor
                doc={saved.content}
                facts={facts}
                onChange={(next) => {
                  setDoc(next);
                  change(next);
                }}
                onReady={setEditor}
                rearranges
                onField={() => setPanel("fields")}
              />
            ) : (
              <AgreementBody doc={doc} variables={PLACEHOLDERS} recipients={recipients} roleLabels={roleLabels} draft timeZone={timeZone} />
            )}
          </article>
        </main>

        <aside
          aria-label="Template details"
          className="scroll-quiet flex w-full shrink-0 flex-col border-t border-line bg-paper max-lg:max-h-[55dvh] max-lg:overflow-y-auto lg:min-h-0 lg:w-[360px] lg:border-t-0 lg:border-l"
        >
          <SheetHandle open={sheet} onToggle={() => setSheet((o) => !o)} />
          {unnamed.length > 0 && editable ? (
            <div className={clsx("border-b border-line px-4 py-3", !sheet && "max-lg:hidden")}>
              <Callout tone="warn" title="Fields for someone who isn't a party">
                The text has fields for {unnamed.map(roleLabel).join(" and ")}. Add {unnamed.length === 1 ? "them" : "each"} as a party, or remove
                those fields.{" "}
                <button
                  type="button"
                  className="font-medium underline underline-offset-2"
                  onClick={() => void saveRoles([...roles, ...unnamed.map((key) => ({ key, label: roleLabel(key), kind: "signer" as const }))].slice(0, 10))}
                >
                  Add as {unnamed.length === 1 ? "a party" : "parties"}
                </button>
              </Callout>
            </div>
          ) : null}
          <Tabs<Panel>
            value={panel}
            onValueChange={show}
            onPress={() => setSheet(true)}
            aria-label="Panels"
            className="flex flex-col [&>[role=tablist]]:px-4 lg:min-h-0 lg:flex-1 max-lg:[&>[role=tablist]]:sticky max-lg:[&>[role=tablist]]:top-5 max-lg:[&>[role=tablist]]:z-10 max-lg:[&>[role=tablist]]:bg-paper"
            tabs={[
              ...(editable
                ? [
                    { value: "fields" as const, label: "Fields", count: fieldCount || undefined },
                    { value: "clauses" as const, label: "Clauses" },
                  ]
                : []),
              { value: "parties", label: "Parties", count: roles.length },
              { value: "details", label: "Details" },
            ]}
          >
            <div className={clsx("scroll-quiet px-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto", !sheet && "max-lg:hidden")}>
              {editable ? (
                <>
                  <TabPanel value="fields">
                    <FieldsPanel editor={editor} parties={parties} doc={doc} variables={PLACEHOLDERS} />
                  </TabPanel>
                  <TabPanel value="clauses">
                    <ClausesPanel editor={editor} focused={clauseAsks} />
                  </TabPanel>
                </>
              ) : null}
              <TabPanel value="parties">
                <PartiesPanel roles={roles} doc={doc} editable={editable} onChange={saveRoles} />
              </TabPanel>
              <TabPanel value="details">
                <DetailsPanel
                  template={saved}
                  category={category}
                  description={description}
                  editable={editable}
                  timeZone={timeZone}
                  onCategory={async (next) => {
                    const before = category;
                    setCategory(next);
                    if (!(await update({ category: next }))) setCategory(before);
                  }}
                  onDescription={async (next) => {
                    if (await update({ description: next })) setDescription(next);
                  }}
                />
              </TabPanel>
            </div>
          </Tabs>
        </aside>
      </div>
      <NewAgreementDialog open={using} onOpenChange={setUsing} templates={[listed]} initialTemplate={listed} />
      {removing ? (
        <RemoveTemplateDialog template={{ id: saved.id, name }} onClose={() => setRemoving(false)} onRemoved={() => router.push("/agreements/templates")} />
      ) : null}
    </div>
  );
}

function TemplateName({ name, editable, onSave }: { name: string; editable: boolean; onSave: (next: string) => Promise<boolean> }) {
  const [value, setValue] = useState(name);
  if (!editable) return <h1 className="min-w-0 truncate text-base font-semibold text-ink">{name}</h1>;
  const save = async () => {
    const next = value.trim();
    if (!next || next === name) {
      setValue(name);
      return;
    }
    if (!(await onSave(next))) setValue(name);
  };
  return (
    <h1 className="min-w-0 flex-1 sm:flex-none">
      <input
        aria-label="Template name"
        value={value}
        maxLength={120}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(name);
            e.currentTarget.blur();
          }
        }}
        className="w-full min-w-[12ch] rounded-sm border border-transparent bg-transparent px-1 text-base font-semibold text-ink hover:border-line focus:border-cta focus:outline-none sm:w-[min(48ch,40vw)]"
      />
    </h1>
  );
}

/**
 * Who signs it, in order: each party's name (what the fields and the New agreement form call them), whether they
 * sign or approve, and their fields. A party with fields in the text stays until its fields go.
 */
function PartiesPanel({
  roles,
  doc,
  editable,
  onChange,
}: {
  roles: TemplateRole[];
  doc: PMDoc;
  editable: boolean;
  onChange: (next: TemplateRole[]) => Promise<void>;
}) {
  const [adding, setAdding] = useState("");
  const fields = fieldsIn(doc);
  const add = () => {
    const label = adding.trim();
    if (!label || roles.length >= 10) return;
    setAdding("");
    void onChange([...roles, { key: roleKeyFor(label, roles.map((r) => r.key)), label, kind: "signer" }]);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted">
        In signing order. When the template is used, each party is matched to a person, and their fields go to them.
      </p>
      <ol className="flex flex-col gap-2">
        {roles.map((r, i) => {
          const c = RECIPIENT_COLORS[i % RECIPIENT_COLORS.length]!;
          const mine = fields.filter((f) => f.role === r.key).length;
          const removeWhy = mine > 0 ? "Remove its fields from the text first." : roles.length === 1 ? "A template needs someone to sign it." : null;
          return (
            <li key={r.key} className="flex flex-col gap-2 rounded-md border border-line p-2.5">
              <div className="flex items-center gap-2">
                <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: c.edge }} />
                {editable ? (
                  <Input
                    key={r.label}
                    aria-label={`Party ${i + 1}`}
                    defaultValue={r.label}
                    maxLength={60}
                    className="h-8"
                    onBlur={(e) => {
                      const label = e.target.value.trim();
                      if (!label) e.target.value = r.label;
                      else if (label !== r.label) void onChange(roles.map((x) => (x.key === r.key ? { ...x, label } : x)));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                ) : (
                  <span className="flex-1 text-sm font-medium text-ink">{r.label}</span>
                )}
                {editable ? (
                  <>
                    <IconButton
                      label="Move up"
                      variant="ghost"
                      size="sm"
                      disabled={i === 0}
                      onClick={() => {
                        const next = [...roles];
                        [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
                        void onChange(next);
                      }}
                    >
                      <ChevronUp aria-hidden />
                    </IconButton>
                    <Tip label={removeWhy ?? `Remove ${r.label}`}>
                      <span>
                        <IconButton
                          label={`Remove ${r.label}`}
                          variant="ghost"
                          size="sm"
                          disabled={removeWhy !== null}
                          onClick={() => void onChange(roles.filter((x) => x.key !== r.key))}
                        >
                          <X aria-hidden />
                        </IconButton>
                      </span>
                    </Tip>
                  </>
                ) : null}
              </div>
              <div className="flex items-center justify-between gap-2 pl-4.5">
                {editable ? (
                  <div className="w-32">
                    <Select
                      aria-label={`How ${r.label} takes part`}
                      value={r.kind}
                      onValueChange={(kind) => void onChange(roles.map((x) => (x.key === r.key ? { ...x, kind: kind as TemplateRole["kind"] } : x)))}
                      options={[
                        { value: "signer", label: "Signs" },
                        { value: "approver", label: "Approves" },
                      ]}
                    />
                  </div>
                ) : (
                  <span className="text-xs text-muted">{r.kind === "approver" ? "Approves" : "Signs"}</span>
                )}
                <span className={clsx("text-xs", mine > 0 && !fields.some((f) => f.role === r.key && f.kind === "signature") ? "text-warn" : "text-muted")}>
                  {mine} {mine === 1 ? "field" : "fields"}
                  {mine > 0 && !fields.some((f) => f.role === r.key && f.kind === "signature") ? " · no signature" : ""}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {editable && roles.length < 10 ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input aria-label="New party" placeholder="Add a party, like Guarantor" value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={60} className="h-8" />
          <Button type="submit" variant="secondary" size="sm" disabled={!adding.trim()}>
            <Plus aria-hidden />
            Add
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function DetailsPanel({
  template: t,
  category,
  description,
  editable,
  timeZone,
  onCategory,
  onDescription,
}: {
  template: TemplateDetail;
  category: TemplateCategory;
  description: string;
  editable: boolean;
  timeZone: string;
  onCategory: (next: TemplateCategory) => Promise<void>;
  onDescription: (next: string) => Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Field label="Category">
        {({ id }) => (
          <Select
            id={id}
            value={category}
            disabled={!editable}
            onValueChange={(v) => void onCategory(v as TemplateCategory)}
            options={TEMPLATE_CATEGORIES.map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] }))}
          />
        )}
      </Field>
      <Field label="Description" hint="Shown on its card in the template gallery.">
        {({ id, describedBy }) => (
          <Textarea
            key={description}
            id={id}
            aria-describedby={describedBy}
            defaultValue={description}
            readOnly={!editable}
            maxLength={300}
            rows={3}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next !== description) void onDescription(next);
            }}
          />
        )}
      </Field>
      <p className="text-xs text-muted">
        {t.source === "spector"
          ? "Written by Spector. The firm's copies are its own to change."
          : `Last changed ${stampText(t.updated_at, timeZone)}${t.updated_by_name ? ` by ${t.updated_by_name}` : ""}.`}
      </p>
      <p className="text-xs text-muted">Agreements made from it keep their own text: changing the template doesn&apos;t change them.</p>
    </div>
  );
}

function SaveState({ status }: { status: BodySaveStatus }) {
  const trouble = status === "error" || status === "stale" || status === "locked";
  return (
    <span role="status" aria-live="polite" className={clsx("inline-flex items-center gap-1 text-xs", trouble ? "text-warn" : "text-muted")}>
      {trouble ? <CloudOff aria-hidden className="size-3.5" /> : null}
      {SAVE_TEXT[status]}
    </span>
  );
}

function BodyLoading() {
  return (
    <div role="status" aria-busy aria-label="Loading the editor" className="flex flex-col gap-3">
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  );
}

export function TemplateViewSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" role="status" aria-busy aria-label="Loading the template">
      <div className="border-b border-line px-6 py-3">
        <Skeleton className="h-6 w-64" />
      </div>
      <div className="flex-1 bg-desk px-8 py-6">
        <Skeleton className="mx-auto h-[600px] max-w-[816px]" />
      </div>
    </div>
  );
}
