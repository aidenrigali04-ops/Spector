"use client";

import {
  ASSUMPTION_STATE_LABELS,
  ASSUMPTION_STATES,
  diffTheory,
  ISSUE_PRIORITY_LABELS,
  REVIEW_VERDICT_LABELS,
  theorySame,
  type AssumptionState,
  type IssuePriority,
  type ReviewVerdict,
  type TheoryEvidence,
  type TheoryIssue,
} from "@spector/core";
import { ChevronLeft, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { theoryAction } from "@/app/(paper)/(app)/matters/[id]/theory/actions";
import type { ViewOnly } from "@/server/crm/view-only";
import type { Assumption, TheoryInput, TheoryPage, TheoryVersion } from "@/server/theory";
import { ViewOnlyBanner } from "../crm/view-only-banner";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Callout, Dialog, EmptyState, Field, Input, Select, Skeleton, Textarea, type BadgeTone } from "../ui";

/*
 * A matter's Theory page (O: Firm operations, slice 7). The case theory is the lawyers' own: each version published
 * with a reason, any two compared, an old one restored as a new version; a change lists what to look at again and
 * never cancels anything. The intake assumptions are the team's: each change kept, the original beside the current.
 */

const PRIORITY_TONE: Record<IssuePriority, BadgeTone> = { high: "danger", medium: "warn", low: "neutral" };
const STATE_TONE: Record<AssumptionState, BadgeTone> = { known: "ok", unknown: "warn", investigable: "blue", confirmed_absent: "neutral" };
const SOURCE_LABEL: Record<string, string> = {
  task: "Task",
  deadline: "Deadline",
  issue_added: "Issue added",
  issue_removed: "Issue dropped",
  proposal: "Proposed",
};

function useStep(matterId: string) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, start] = useTransition();
  const run = (input: TheoryInput, done?: string, after?: () => void) =>
    start(async () => {
      const r = await theoryAction(matterId, input);
      if (!r.ok) {
        notify(r.message);
        router.refresh();
        return;
      }
      if (done) notify(done);
      after?.();
      router.refresh();
    });
  return { busy, run };
}

export function TheoryScreen({ matter, theory, assumptions, reviews, people, timeZone, viewOnly = null }: TheoryPage & { timeZone: string; viewOnly?: ViewOnly | null }) {
  const readOnly = viewOnly !== null;
  const when = (iso: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(iso));
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-8 px-4 pt-4 pb-12 md:px-8">
        <div>
          <Link href={`/matters/${matter.id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ChevronLeft aria-hidden className="size-4" />
            {matter.number ? `${matter.number} · ` : ""}
            {matter.name}
          </Link>
          <h1 className="mt-2 text-xl font-semibold text-ink">Theory</h1>
        </div>
        {viewOnly ? <ViewOnlyBanner object="matter" ask={viewOnly.ask} /> : null}
        {theory ? (
          <CaseTheory matterId={matter.id} versions={theory.versions} review={theory.review} readOnly={readOnly} when={when} />
        ) : (
          <section aria-labelledby="theory-heading" className="flex flex-col gap-2">
            <h2 id="theory-heading" className="text-base font-semibold text-ink">
              Case theory
            </h2>
            <p className="text-sm text-muted">Only the matter&apos;s lawyers see its case theory.</p>
          </section>
        )}
        <IntakeAssumptions matterId={matter.id} assumptions={assumptions} reviews={reviews} people={people} readOnly={readOnly} when={when} />
      </div>
    </div>
  );
}

function CaseTheory({
  matterId,
  versions,
  review,
  readOnly,
  when,
}: {
  matterId: string;
  versions: TheoryVersion[];
  review: NonNullable<TheoryPage["theory"]>["review"];
  readOnly: boolean;
  when: (iso: string) => string;
}) {
  const { busy, run } = useStep(matterId);
  const [editing, setEditing] = useState(false);
  const [restoring, setRestoring] = useState<TheoryVersion | null>(null);
  const [compare, setCompare] = useState<[string, string] | null>(null);
  const [proposal, setProposal] = useState("");
  const latest = versions[0];
  return (
    <section aria-labelledby="theory-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="theory-heading" className="text-base font-semibold text-ink">
            Case theory
          </h2>
          <p className="text-sm text-muted">The matter&apos;s lawyers only. Each version is kept; changing it never cancels a task or deadline.</p>
        </div>
        <div className="flex gap-2">
          {versions.length > 1 ? (
            <Button size="sm" onClick={() => setCompare([versions[1]!.id, versions[0]!.id])}>
              Compare versions
            </Button>
          ) : null}
          {readOnly ? null : (
            <Button variant="primary" size="sm" onClick={() => setEditing(true)}>
              {latest ? "Publish a new version" : "Write the case theory"}
            </Button>
          )}
        </div>
      </div>

      {latest ? (
        <article className="rounded-md border border-line bg-card p-4">
          <p className="text-sm text-muted">
            Version {latest.version}
            {latest.restored_from_version ? ` (restored from version ${latest.restored_from_version})` : ""} · {latest.published_by_name ?? "A lawyer"},{" "}
            {when(latest.published_at)} · “{latest.reason}”
          </p>
          <TheoryBody v={latest} />
        </article>
      ) : (
        <EmptyState title="No case theory yet">{readOnly ? "This matter has no case theory." : "Write the issues, the working assumptions and the evidence they rest on."}</EmptyState>
      )}

      {latest && versions.length > 1 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">Review after version {latest.version}</h3>
          {review.length === 0 ? <p className="text-sm text-muted">Nothing was in flight on the matter.</p> : null}
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {review.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0 text-sm text-ink">
                  <Badge tone="outline" className="mr-2">
                    {SOURCE_LABEL[item.source]}
                  </Badge>
                  {item.label}
                </span>
                {item.source === "proposal" ? (
                  <Badge tone="blue">{REVIEW_VERDICT_LABELS.new_work}</Badge>
                ) : readOnly ? (
                  <Badge tone="neutral">{item.verdict ? REVIEW_VERDICT_LABELS[item.verdict] : "Not marked yet"}</Badge>
                ) : (
                  <Select
                    aria-label={`Review of ${item.label}`}
                    value={item.verdict ?? undefined}
                    placeholder="Mark it"
                    disabled={busy}
                    onValueChange={(v) => run({ op: "mark", item_id: item.id, verdict: v as ReviewVerdict })}
                    options={(Object.keys(REVIEW_VERDICT_LABELS) as ReviewVerdict[]).map((k) => ({ value: k, label: REVIEW_VERDICT_LABELS[k] }))}
                    className="w-44"
                  />
                )}
              </li>
            ))}
          </ul>
          {readOnly ? null : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run({ op: "propose", version_id: latest.id, label: proposal }, "Proposed.", () => setProposal(""));
              }}
            >
              <Input aria-label="Propose new work" placeholder="Propose new work" value={proposal} onChange={(e) => setProposal(e.target.value)} maxLength={300} />
              <Button type="submit" disabled={!proposal.trim() || busy}>
                Propose
              </Button>
            </form>
          )}
        </div>
      ) : null}

      {versions.length > 1 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-2">Earlier versions ({versions.length - 1})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {versions.slice(1).map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink-2">
                  Version {v.version} · {v.published_by_name ?? "A lawyer"}, {when(v.published_at)} · “{v.reason}”
                </span>
                {readOnly ? null : (
                  <Button variant="ghost" size="xs" onClick={() => setRestoring(v)}>
                    Restore
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {editing ? <TheoryEditor matterId={matterId} latest={latest} onClose={() => setEditing(false)} /> : null}
      {restoring && latest ? (
        <ReasonDialog
          title={`Restore version ${restoring.version}`}
          description={`It's published again as version ${latest.version + 1}; every version stays in the history.`}
          submit="Restore"
          onClose={() => setRestoring(null)}
          onSubmit={(reason) => run({ op: "restore", version_id: restoring.id, reason, base: latest.version }, "Restored.", () => setRestoring(null))}
        />
      ) : null}
      {compare ? <CompareDialog versions={versions} pair={compare} onPair={setCompare} onClose={() => setCompare(null)} /> : null}
    </section>
  );
}

function TheoryBody({ v }: { v: Pick<TheoryVersion, "issues" | "assumptions" | "evidence"> }) {
  return (
    <div className="mt-3 grid gap-4 md:grid-cols-3">
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">Issues</h3>
        <ul className="mt-1 flex flex-col gap-1 text-sm text-ink">
          {v.issues.map((i) => (
            <li key={i.title} className="flex items-center gap-2">
              <Badge tone={PRIORITY_TONE[i.priority]}>{ISSUE_PRIORITY_LABELS[i.priority]}</Badge>
              {i.title}
            </li>
          ))}
          {v.issues.length === 0 ? <li className="text-muted">None</li> : null}
        </ul>
      </div>
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">Assumptions</h3>
        <ul className="mt-1 list-disc pl-4 text-sm text-ink">
          {v.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">Evidence</h3>
        <ul className="mt-1 flex flex-col gap-1 text-sm text-ink">
          {v.evidence.map((e) => (
            <li key={`${e.label}${e.note ?? ""}`}>
              {e.label}
              {e.note ? <span className="text-muted"> · {e.note}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function TheoryEditor({ matterId, latest, onClose }: { matterId: string; latest: TheoryVersion | undefined; onClose: () => void }) {
  const { busy, run } = useStep(matterId);
  const [issues, setIssues] = useState<TheoryIssue[]>(latest?.issues.length ? latest.issues : [{ title: "", priority: "high" }]);
  const [assumptions, setAssumptions] = useState((latest?.assumptions ?? []).join("\n"));
  const [evidence, setEvidence] = useState<TheoryEvidence[]>(latest?.evidence ?? []);
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title={latest ? `Version ${latest.version + 1}` : "Case theory"}
      description="Publishing keeps the earlier versions. Open tasks and deadlines stay as they are; you'll get a list to review."
      width={640}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!reason.trim() || busy}
            onClick={() =>
              run(
                {
                  op: "publish",
                  matter_id: matterId,
                  issues: issues.filter((i) => i.title.trim()),
                  assumptions: assumptions.split("\n").map((s) => s.trim()).filter(Boolean),
                  evidence: evidence.filter((e) => e.label.trim()),
                  reason,
                  base: latest?.version ?? 0,
                },
                "Published.",
                onClose,
              )
            }
          >
            Publish
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink">Issues</legend>
          {issues.map((i, n) => (
            <div key={n} className="flex gap-2">
              <Input
                aria-label={`Issue ${n + 1}`}
                value={i.title}
                maxLength={200}
                onChange={(e) => setIssues(issues.map((x, k) => (k === n ? { ...x, title: e.target.value } : x)))}
              />
              <Select
                aria-label={`Issue ${n + 1} priority`}
                value={i.priority}
                onValueChange={(v) => setIssues(issues.map((x, k) => (k === n ? { ...x, priority: v as IssuePriority } : x)))}
                options={(["high", "medium", "low"] as const).map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }))}
                className="w-32"
              />
              <Button variant="ghost" aria-label={`Remove issue ${n + 1}`} onClick={() => setIssues(issues.filter((_, k) => k !== n))}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button variant="link" size="sm" className="self-start" onClick={() => setIssues([...issues, { title: "", priority: "medium" }])}>
            <Plus aria-hidden />
            Add an issue
          </Button>
        </fieldset>
        <Field label="Assumptions" hint="One to a line.">
          {(ids) => <Textarea id={ids.id} rows={3} value={assumptions} onChange={(e) => setAssumptions(e.target.value)} />}
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink">Evidence</legend>
          {evidence.map((ev, n) => (
            <div key={n} className="flex gap-2">
              <Input
                aria-label={`Evidence ${n + 1}`}
                placeholder="What it is"
                value={ev.label}
                maxLength={200}
                onChange={(e) => setEvidence(evidence.map((x, k) => (k === n ? { ...x, label: e.target.value } : x)))}
              />
              <Input
                aria-label={`Evidence ${n + 1} note`}
                placeholder="What it shows"
                value={ev.note ?? ""}
                maxLength={1000}
                onChange={(e) => setEvidence(evidence.map((x, k) => (k === n ? { ...x, note: e.target.value } : x)))}
              />
              <Button variant="ghost" aria-label={`Remove evidence ${n + 1}`} onClick={() => setEvidence(evidence.filter((_, k) => k !== n))}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button variant="link" size="sm" className="self-start" onClick={() => setEvidence([...evidence, { label: "" }])}>
            <Plus aria-hidden />
            Add evidence
          </Button>
        </fieldset>
        <Field label="Why it changed">{(ids) => <Textarea id={ids.id} rows={2} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function CompareDialog({
  versions,
  pair,
  onPair,
  onClose,
}: {
  versions: TheoryVersion[];
  pair: [string, string];
  onPair: (p: [string, string]) => void;
  onClose: () => void;
}) {
  const a = versions.find((v) => v.id === pair[0]) ?? versions[1]!;
  const b = versions.find((v) => v.id === pair[1]) ?? versions[0]!;
  const d = diffTheory(a, b);
  const options = versions.map((v) => ({ value: v.id, label: `Version ${v.version}` }));
  const line = (sign: "+" | "−", text: string, key: string) => (
    <li key={key} className={sign === "+" ? "text-ok" : "text-danger"}>
      {sign} {text}
    </li>
  );
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())} title="Compare versions" width={640}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-sm">
          <Select aria-label="From version" value={a.id} onValueChange={(v) => onPair([v, b.id])} options={options} className="w-36" />
          <span className="text-muted">to</span>
          <Select aria-label="To version" value={b.id} onValueChange={(v) => onPair([a.id, v])} options={options} className="w-36" />
        </div>
        {theorySame(d) ? (
          <p className="text-sm text-muted">They read the same.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {d.issuesAdded.map((i) => line("+", `Issue: ${i.title} (${ISSUE_PRIORITY_LABELS[i.priority]})`, `ia${i.title}`))}
            {d.issuesRemoved.map((i) => line("−", `Issue: ${i.title}`, `ir${i.title}`))}
            {d.priorityChanged.map((p) => (
              <li key={`p${p.title}`} className="text-ink">
                ~ {p.title}: {ISSUE_PRIORITY_LABELS[p.from]} → {ISSUE_PRIORITY_LABELS[p.to]}
              </li>
            ))}
            {d.assumptionsAdded.map((s) => line("+", `Assumption: ${s}`, `aa${s}`))}
            {d.assumptionsRemoved.map((s) => line("−", `Assumption: ${s}`, `ar${s}`))}
            {d.evidenceAdded.map((e) => line("+", `Evidence: ${e.label}`, `ea${e.label}${e.note ?? ""}`))}
            {d.evidenceRemoved.map((e) => line("−", `Evidence: ${e.label}`, `er${e.label}${e.note ?? ""}`))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function ReasonDialog({
  title,
  description,
  submit,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  submit: string;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!reason.trim()} onClick={() => onSubmit(reason)}>
            {submit}
          </Button>
        </>
      }
    >
      <Field label="Why">{(ids) => <Textarea id={ids.id} rows={2} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Dialog>
  );
}

function IntakeAssumptions({
  matterId,
  assumptions,
  reviews,
  people,
  readOnly,
  when,
}: {
  matterId: string;
  assumptions: Assumption[];
  reviews: TheoryPage["reviews"];
  people: TheoryPage["people"];
  readOnly: boolean;
  when: (iso: string) => string;
}) {
  const { busy, run } = useStep(matterId);
  const [editing, setEditing] = useState<Assumption | "new" | null>(null);
  const [revisiting, setRevisiting] = useState(false);
  return (
    <section aria-labelledby="intake-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="intake-heading" className="text-base font-semibold text-ink">
            Intake assumptions
          </h2>
          <p className="text-sm text-muted">What the firm took for granted when it took the matter. Nothing here decides anything by itself.</p>
        </div>
        {readOnly ? null : (
          <div className="flex gap-2">
            {assumptions.length ? (
              <Button size="sm" disabled={busy} onClick={() => setRevisiting(true)}>
                Revisit at a milestone
              </Button>
            ) : null}
            <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
              Add an assumption
            </Button>
          </div>
        )}
      </div>
      {assumptions.length === 0 ? (
        <EmptyState title="No assumptions yet">{readOnly ? "Nobody has listed any." : "List what intake took for granted: coverage, limits, dates, who the parties are."}</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
          {assumptions.map((a) => {
            const changed = a.revisions > 1 && (a.original.state !== a.state || a.original.value !== a.value);
            return (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-ink">{a.question}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2">
                    <Badge tone={STATE_TONE[a.state]}>{ASSUMPTION_STATE_LABELS[a.state]}</Badge>
                    {a.value ? <span className="text-ink">{a.value}</span> : null}
                  </p>
                  {changed ? (
                    <p className="mt-1 text-muted">
                      At intake: {ASSUMPTION_STATE_LABELS[a.original.state]}
                      {a.original.value ? `, ${a.original.value}` : ""}
                    </p>
                  ) : null}
                  <p className="mt-1 text-muted">
                    {[a.origin && `From ${a.origin}`, a.affects && `Affects ${a.affects}`, a.owner_name && `Owner ${a.owner_name}`, a.follow_up && `Follow up ${a.follow_up}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {readOnly ? null : (
                  <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>
                    Update
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {reviews.length ? (
        <p className="text-sm text-muted">
          Revisited: {reviews.map((r) => `${r.milestone} (${r.reviewed_by_name ?? "someone"}, ${when(r.reviewed_at)})`).join("; ")}
        </p>
      ) : null}
      {editing ? <AssumptionDialog matterId={matterId} assumption={editing === "new" ? null : editing} people={people} onClose={() => setEditing(null)} /> : null}
      {revisiting ? (
        <MilestoneDialog onClose={() => setRevisiting(false)} onSubmit={(milestone) => run({ op: "revisit", matter_id: matterId, milestone }, "Revisit recorded.", () => setRevisiting(false))} />
      ) : null}
    </section>
  );
}

function AssumptionDialog({
  matterId,
  assumption: a,
  people,
  onClose,
}: {
  matterId: string;
  assumption: Assumption | null;
  people: TheoryPage["people"];
  onClose: () => void;
}) {
  const { busy, run } = useStep(matterId);
  const [question, setQuestion] = useState(a?.question ?? "");
  const [state, setState] = useState<AssumptionState>(a?.state ?? "unknown");
  const [value, setValue] = useState(a?.value ?? "");
  const [origin, setOrigin] = useState(a?.origin ?? "");
  const [affects, setAffects] = useState(a?.affects ?? "");
  const [owner, setOwner] = useState(a?.owner_id ?? "");
  const [followUp, setFollowUp] = useState(a?.follow_up ?? "");
  const fields = { state, value, origin, affects, owner_id: owner || null, follow_up: followUp || null };
  const ready = (a || question.trim()) && (state !== "known" || value.trim());
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title={a ? a.question : "Add an assumption"}
      description={a ? "The earlier state stays in its history." : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!ready || busy}
            onClick={() =>
              run(
                a ? { op: "update_assumption", assumption_id: a.id, ...fields } : { op: "add_assumption", matter_id: matterId, question, ...fields },
                "Saved.",
                onClose,
              )
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {a ? null : <Field label="Assumption">{(ids) => <Input id={ids.id} value={question} maxLength={300} onChange={(e) => setQuestion(e.target.value)} />}</Field>}
        <Field label="State">
          {(ids) => (
            <Select
              id={ids.id}
              value={state}
              onValueChange={(v) => setState(v as AssumptionState)}
              options={ASSUMPTION_STATES.map((s) => ({ value: s, label: ASSUMPTION_STATE_LABELS[s] }))}
            />
          )}
        </Field>
        <Field label="What is known" optional={state !== "known"}>
          {(ids) => <Input id={ids.id} value={value} maxLength={1000} onChange={(e) => setValue(e.target.value)} />}
        </Field>
        <Field label="Where it came from" optional>
          {(ids) => <Input id={ids.id} value={origin} maxLength={300} onChange={(e) => setOrigin(e.target.value)} />}
        </Field>
        <Field label="The decision it affects" optional>
          {(ids) => <Input id={ids.id} value={affects} maxLength={300} onChange={(e) => setAffects(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Owner" optional>
            {(ids) => <Select id={ids.id} value={owner || undefined} placeholder="Nobody" onValueChange={setOwner} options={people.map((p) => ({ value: p.id, label: p.name }))} />}
          </Field>
          <Field label="Follow up" optional>
            {(ids) => <Input id={ids.id} type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />}
          </Field>
        </div>
        {state === "unknown" ? <Callout tone="info">An unknown never rejects or closes the matter by itself.</Callout> : null}
      </div>
    </Dialog>
  );
}

function MilestoneDialog({ onSubmit, onClose }: { onSubmit: (milestone: string) => void; onClose: () => void }) {
  const [milestone, setMilestone] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="Revisit at a milestone"
      description="Records how every assumption stands now, beside how it stood at intake."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!milestone.trim()} onClick={() => onSubmit(milestone)}>
            Record
          </Button>
        </>
      }
    >
      <Field label="Milestone">
        {(ids) => <Input id={ids.id} placeholder="Complaint filed, close of discovery, mediation…" value={milestone} maxLength={200} onChange={(e) => setMilestone(e.target.value)} />}
      </Field>
    </Dialog>
  );
}

export function TheorySkeleton() {
  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pt-4 md:px-8" role="status" aria-busy aria-label="Loading the theory">
      <Skeleton className="h-7 w-32" />
      <Skeleton className="mt-6 h-32 w-full" />
      <Skeleton className="mt-4 h-24 w-full" />
    </div>
  );
}
