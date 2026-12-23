import "server-only";
import type { ClaimedJob, JobStep, WorkflowConsumerSettings } from "@spector/core";
import {
  askWorkflowJob,
  checkpointWorkflowJob,
  claimWorkflowJob,
  failWorkflowJob,
  finishWorkflowJob,
  setWorkflowConsumer,
  type SpectorDb,
} from "@spector/db";

/**
 * The runner for background jobs (F track, slice 3). A consumer is a name, a version, the topics it listens to
 * and one function: given a claimed job, say what happens next. The database has already checked the job against
 * the record as it stands and against what its actor may still see, so the handler starts from a job worth doing.
 * It reads what it needs itself, as the job's actor, and resumes from `job.checkpoint`.
 *
 * A handler may ask a person (`ask`): the job waits for the review run and comes back with `job.runId` once every
 * proposal in it is decided. It has no way to approve anything.
 */
export interface WorkflowConsumer extends WorkflowConsumerSettings {
  handle(job: ClaimedJob): Promise<JobStep>;
}

export interface RunnerTally {
  claimed: number;
  done: number;
  skipped: number;
  waiting: number;
  asked: number;
  failed: number;
  /** Jobs whose lease passed to another worker while this one worked: its result was dropped. */
  lost: number;
}

/** Registers the consumer (idempotent), then claims and runs its jobs until none is ready or `max` is reached. */
export async function runWorkflowJobs(
  db: SpectorDb,
  consumer: WorkflowConsumer,
  opts: { worker: string; max?: number; leaseSeconds?: number },
): Promise<RunnerTally> {
  const { handle, ...settings } = consumer;
  await setWorkflowConsumer(db, settings);
  const tally: RunnerTally = {
    claimed: 0,
    done: 0,
    skipped: 0,
    waiting: 0,
    asked: 0,
    failed: 0,
    lost: 0,
  };
  const lease = opts.leaseSeconds ?? 60;
  for (let i = 0; i < (opts.max ?? 25); i++) {
    const job = await claimWorkflowJob(db, consumer.name, consumer.version, opts.worker, lease);
    if (!job) break;
    tally.claimed++;
    let step: JobStep;
    try {
      step = await handle(job);
    } catch (err) {
      // The error's kind only: a message can quote what the handler was reading.
      const outcome = await failWorkflowJob(
        db,
        job.id,
        opts.worker,
        err instanceof Error ? err.name : "Error",
      );
      if (outcome === "lost") tally.lost++;
      else tally.failed++;
      continue;
    }
    try {
      if (step.do === "done" || step.do === "skip") {
        const ended = await finishWorkflowJob(
          db,
          job.id,
          opts.worker,
          step.do === "done" ? "done" : "skipped",
          step.do === "skip" ? step.reason : undefined,
        );
        if (!ended) tally.lost++;
        else if (step.do === "done") tally.done++;
        else tally.skipped++;
      } else if (step.do === "wait") {
        const saved = await checkpointWorkflowJob(db, job.id, opts.worker, step.checkpoint, {
          waitSeconds: step.seconds,
          costCents: step.costCents,
        });
        if (saved === "ok") tally.waiting++;
        else if (saved === "lost") tally.lost++;
        else tally.failed++;
      } else {
        const run = await askWorkflowJob(db, job.id, opts.worker, {
          title: step.title,
          items: step.items,
          checkpoint: step.checkpoint,
        });
        if (run) tally.asked++;
        else tally.lost++;
      }
    } catch (err) {
      // A step the database refused (a second ask, a checkpoint too large): a failed try, not a stuck lease.
      const outcome = await failWorkflowJob(
        db,
        job.id,
        opts.worker,
        `step_refused:${step.do}`,
      ).catch(() => "lost" as const);
      if (outcome === "lost") tally.lost++;
      else tally.failed++;
    }
  }
  return tally;
}
