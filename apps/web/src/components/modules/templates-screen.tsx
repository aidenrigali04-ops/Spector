import { cn } from "@/lib/cn";
import { CircleCheck, CircleDashed, Clock3, FileText, GitBranch, Inbox, Plus } from "lucide-react";
import { OPEN_TEMPLATE, PRACTICE_AREAS, TEMPLATES, type TemplateStatus } from "./sample-data";
import { EmptyState, InertButton, ListRow, ModuleScreen, PageHeader, Panel, SearchField, StatusTag, type Tone } from "./shared";

const STATUS: Record<TemplateStatus, { label: string; tone: Tone; icon: typeof CircleCheck }> = {
  approved: { label: "Approved", tone: "good", icon: CircleCheck },
  waiting: { label: "Waiting for approval", tone: "attention", icon: Clock3 },
  draft: { label: "Draft", tone: "neutral", icon: CircleDashed },
};

/** Templates: a gallery by practice area, and one template open with its merge fields and clauses. */
export function TemplatesScreen() {
  return (
    <ModuleScreen>
      <PageHeader
        title="Templates"
        purpose="The firm's approved starting points, filled from the client record."
        action="New template"
        icon={Plus}
      />

      <section aria-label="Template gallery" className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-center @2xl:justify-between">
          <div role="group" aria-label="Practice area" className="flex flex-wrap gap-2">
            {PRACTICE_AREAS.map((area, i) => (
              <InertButton
                key={area}
                size="sm"
                variant={i === 0 ? "secondary" : "ghost"}
                aria-pressed={i === 0}
                className={cn("rounded-full", i === 0 && "border border-border")}
              >
                {area}
              </InertButton>
            ))}
          </div>
          <SearchField label="Search templates" placeholder="Search templates" className="w-full @2xl:w-64" />
        </div>
        <ul className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3">
          {TEMPLATES.map((t) => {
            const s = STATUS[t.status];
            const open = t.name === OPEN_TEMPLATE.name;
            return (
              <li
                key={t.name}
                aria-current={open ? "true" : undefined}
                className={cn(
                  "flex flex-col gap-3 rounded-control border bg-card p-4",
                  open ? "border-primary" : "border-border",
                )}
              >
                <div className="flex items-start gap-3">
                  <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-small font-medium">{t.name}</p>
                    <p className="text-caption text-muted-foreground">
                      {t.area === "All" ? "Every practice" : t.area} · {t.state} · Attorney reviewed {t.reviewed}
                    </p>
                  </div>
                </div>
                <StatusTag tone={s.tone} icon={s.icon} label={s.label} className="self-start" />
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel
          title={OPEN_TEMPLATE.name}
          description={OPEN_TEMPLATE.version}
          actions={
            <>
              <InertButton size="sm">Preview with a client</InertButton>
              <InertButton size="sm" variant="ghost">
                Edit
              </InertButton>
            </>
          }
        >
          <div className="flex flex-col gap-6">
            <section aria-labelledby="tpl-fields" className="flex flex-col gap-2">
              <h3 id="tpl-fields" className="text-small font-medium text-muted-foreground">
                Merge fields
              </h3>
              <ul className="flex flex-wrap gap-2">
                {OPEN_TEMPLATE.fields.map((f) => (
                  <li
                    key={f}
                    className="inline-flex h-7 items-center rounded-full border border-border bg-secondary px-3 text-small text-secondary-foreground"
                  >
                    {f}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="tpl-clauses" className="flex flex-col gap-2">
              <h3 id="tpl-clauses" className="text-small font-medium text-muted-foreground">
                Clauses
              </h3>
              <ol className="flex flex-col">
                {OPEN_TEMPLATE.clauses.map((c, i) => (
                  <ListRow
                    key={c.name}
                    lead={<span className="w-6 shrink-0 text-small text-muted-foreground">{i + 1}.</span>}
                    title={c.name}
                    detail={c.condition ? `Shown only for: ${c.condition}` : "Always included · Linked to the clause library"}
                    trail={c.condition ? <StatusTag tone="neutral" icon={GitBranch} label="Optional" /> : null}
                  />
                ))}
              </ol>
            </section>
          </div>
        </Panel>
        <Panel title="Approvals" description="Changed templates wait for an approver.">
          <EmptyState icon={Inbox} title="Nothing waiting for you" line="When someone changes a template you approve, it shows here." />
        </Panel>
      </div>
    </ModuleScreen>
  );
}
