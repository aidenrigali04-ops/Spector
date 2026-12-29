import { draftFromMatter, type MatterDraftResult, type MatterFactSource } from "@spector/brain";
import { liveModelFromEnv } from "@/lib/connector/live-model";

export interface DraftDocumentInput {
  /** The kind of document ("demand letter"). */
  kind: string;
  /** What the lawyer asked the document to do. */
  instructions: string;
  matterId: string;
  matterName: string;
  /** Spector's made-up sample matter. */
  sample: boolean;
  /** The matter's own file, as read for the person who asked. */
  sources: MatterFactSource[];
  /** The member the draft is written for; null for a demo link. */
  member: { userId: string; firmId: string } | null;
}

/** The longest the writer may take. Past it the draft is given up on, inside the step's own time. */
export const DRAFT_TIMEOUT_MS = 200_000;

/**
 * The one model call. Never throws for a tooling problem: that is `unavailable`. It is never tried twice (see
 * `maxRetries` below): a second attempt would pay for the draft again and count it once.
 */
export async function draftStep(input: DraftDocumentInput): Promise<MatterDraftResult> {
  "use step";
  const live = await liveModelFromEnv(process.env)(input.member, input.matterId).catch(() => null);
  if (!live) return { status: "unavailable" };
  try {
    return await draftFromMatter({ kind: input.kind, instructions: input.instructions, sources: input.sources, signal: AbortSignal.timeout(DRAFT_TIMEOUT_MS) }, live.model);
  } catch {
    return { status: "unavailable" };
  } finally {
    await live.done().catch(() => undefined);
  }
}
draftStep.maxRetries = 0;
