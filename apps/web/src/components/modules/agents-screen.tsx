import { cn } from "@/lib/cn";
import { BookOpenText, CalendarRange, Check, Circle, FileSearch, Hand, Pause, Plus, Square, type LucideIcon } from "lucide-react";
import { AGENT_JOBS, AGENT_RUN, type StepState } from "./sample-data";
import { Avatar, InertButton, ModuleScreen, PageHeader, Panel, StatusTag } from "./shared";

const JOB_ICONS: LucideIcon[] = [BookOpenText, CalendarRange, FileSearch];

const STEP: Record<StepState, { word: string; icon: LucideIcon; className: string }> = {
  done: { word: "Done", icon: Check, className: "text-success" },
  waiting: { word: "Waiting for you", icon: Hand, className: "text-status-review-fg" },
  next: { word: "Next", icon: Circle, className: "text-muted-foreground" },
};

/** Agents: the three ready-made jobs, and one job part way through, waiting for a person's approval. */
export function AgentsScreen() {
  const run = AGENT_RUN;
  return (
    <ModuleScreen>
      <PageHeader
        title="Agents"
        purpose="Hand off a multi-step job, watch each step, approve anything that leaves the firm."
        action="New job"
        icon={Plus}
      />

      <section aria-labelledby="agent-jobs" className="flex flex-col gap-3">
        <h2 id="agent-jobs" className="text-body font-medium tracking-headline">
          Ready-made jobs
        </h2>
        <ul className="grid gap-3 @2xl:grid-cols-3">
          {AGENT_JOBS.map((job, i) => {
            const Icon = JOB_ICONS[i] ?? BookOpenText;
            return (
              <li key={job.name} className="flex flex-col gap-3 rounded-control border border-border bg-card p-4">
                <Icon aria-hidden className="size-5 text-muted-foreground" />
                <div className="flex flex-col gap-1">
                  <p className="text-small font-medium">{job.name}</p>
                  <p className="text-small text-muted-foreground">{job.use}</p>
                </div>
                <p className="text-caption text-muted-foreground">Needs: {job.needs}</p>
                <InertButton size="sm" className="self-start">
                  Start
                </InertButton>
              </li>
            );
          })}
        </ul>
      </section>

      <Panel
        title={run.title}
        description={`${run.matter} · Started ${run.started} by ${run.startedBy.name} · ${run.budget}`}
        actions={
          <>
            <InertButton size="sm" variant="ghost">
              <Pause aria-hidden />
              Pause
            </InertButton>
            <InertButton size="sm" variant="ghost">
              <Square aria-hidden />
              Stop
            </InertButton>
          </>
        }
      >
        <div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="agent-steps" className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="agent-steps" className="text-small font-medium text-muted-foreground">
                Steps
              </h3>
              <StatusTag tone="attention" icon={Hand} label="Waiting for approval" />
            </div>
            <ol className="flex flex-col border-t border-border">
              {run.steps.map((s) => {
                const step = STEP[s.state];
                return (
                  <li key={s.label} className="flex items-start gap-3 border-b border-border py-3">
                    <step.icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", step.className)} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-small">{s.label}</span>
                      <span className="text-caption text-muted-foreground">{s.detail}</span>
                    </div>
                    <span className="shrink-0 text-small text-muted-foreground">{step.word}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section
            aria-labelledby="agent-approval"
            className="flex flex-col gap-4 self-start rounded-control border border-border bg-muted p-4"
          >
            <div className="flex items-center gap-2">
              <Hand aria-hidden className="size-4 text-status-review-fg" />
              <h3 id="agent-approval" className="text-small font-medium">
                Your approval is needed
              </h3>
            </div>
            <p className="text-small">{run.approval.action}.</p>
            <dl className="flex flex-col gap-2 text-small">
              <div className="flex flex-col gap-1">
                <dt className="text-caption text-muted-foreground">To</dt>
                <dd>{run.approval.to}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-caption text-muted-foreground">Attachment</dt>
                <dd>{run.approval.attachment}</dd>
              </div>
            </dl>
            <div className="flex items-center gap-2">
              <Avatar person={run.startedBy} className="size-6" />
              <p className="text-caption text-muted-foreground">Nothing is sent until {run.startedBy.name} or a partner approves.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <InertButton size="sm" variant="secondary">
                Approve and send
              </InertButton>
              <InertButton size="sm">Edit first</InertButton>
              <InertButton size="sm" variant="ghost">
                Don&apos;t send
              </InertButton>
            </div>
          </section>
        </div>
      </Panel>
    </ModuleScreen>
  );
}
