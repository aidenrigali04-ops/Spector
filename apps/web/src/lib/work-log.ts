import "server-only";
import { loggedModel, withCallContext, type CallContext, type LoggedModel, type StructuredModel, type TextModel } from "@spector/brain";
import { workLogActorForRun, workLogSink, type SpectorDb } from "@spector/db";
import { firmDbFromEnv, firmDbOn } from "./db";
import { chooseAppSpendStore } from "./shared-stores";

type Env = Record<string, string | undefined>;

/** How long a step or a chat turn waits, at most, for its work-log rows before it returns. */
export const WORK_LOG_FLUSH_MS = 2_000;

/*
 * Every model the app builds (a check's steps, a chat turn) passes through `workLogged` or `runWorkLog`, so each
 * chooses the process's spend store (`chooseAppSpendStore`) before its first call: a chat call never depends on a
 * check having chosen it. With nothing usable the choice refuses, never a second total.
 */

/**
 * `model`, writing one AI work log row per call to the firm database, as `ids.memberId`, tagged with `ids`.
 * Writing is never awaited by a call and never changes one (see `loggedModel`); `flush` waits for the rows.
 */
export function workLogged(model: StructuredModel & Partial<TextModel>, db: SpectorDb, ids: Omit<CallContext, "purpose">): LoggedModel {
  chooseAppSpendStore();
  const logged = loggedModel(model, workLogSink(db));
  const tagged = withCallContext(logged, ids);
  const generateText = tagged.generateText?.bind(tagged);
  // Free text (a chat's general answer) is logged the same way, when the model has it.
  return { generate: (req) => tagged.generate(req), ...(generateText ? { generateText } : {}), flush: () => logged.flush() };
}

let warned = false;

/**
 * A workflow check's model, logged as the member who ran it when the firm database is on and the run has a
 * firm row; `model` itself when the database is off. The database is the app's firm database
 * (`firmDbFromEnv`: the hosted one when configured, else the local one), opened on the first call if this process hasn't yet; the author is read once, on the
 * first call, so building a step's dependencies never touches the database. A run with no firm row (a
 * visitor's check, a chat's check, which its turn logs) passes calls through unlogged. A failed look-up is
 * reported once, with the run id only, and the check goes on unlogged.
 */
export function runWorkLog(
  model: StructuredModel,
  runId: string,
  env: Env,
  findDb: () => Promise<SpectorDb | null> = () => firmDbFromEnv(env),
): StructuredModel {
  chooseAppSpendStore(env);
  if (!firmDbOn(env)) return model;
  let target: Promise<LoggedModel | null> | undefined;
  const resolve = () =>
    (target ??= (async () => {
      const db = await findDb();
      if (!db) return null;
      const actor = await workLogActorForRun(db, runId);
      return actor ? workLogged(model, db, { firmId: actor.firmId, memberId: actor.userId, runId }) : null;
    })().catch(() => {
      if (!warned) {
        warned = true;
        console.error("The AI work log is off for this check: its author couldn't be read.", { runId });
      }
      return null;
    }));
  const wrapped: LoggedModel = {
    async generate(req) {
      const logged = await resolve();
      return logged ? logged.generate(req) : model.generate(req);
    },
    async flush() {
      const logged = target ? await target : null;
      await logged?.flush();
    },
  };
  return wrapped;
}

/**
 * Waits for `model`'s work-log rows, at most `boundMs`, when it logs; otherwise returns at once. Never throws:
 * a check or a turn never fails or hangs on its log.
 */
export async function flushWorkLog(model: StructuredModel, boundMs: number = WORK_LOG_FLUSH_MS): Promise<void> {
  const flush = (model as Partial<LoggedModel>).flush;
  if (typeof flush !== "function") return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve()
        .then(() => flush.call(model))
        .catch(() => undefined),
      new Promise<void>((done) => {
        timer = setTimeout(done, boundMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
