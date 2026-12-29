import { z } from "zod";

/**
 * Review once, commit once (F track, slice 2). A run is a set of proposed changes about one client or one matter.
 * A person approves or skips each; an approval saves the change exactly once. Nothing here is written by a model:
 * proposals come from a person or a fixture.
 */
export const PROPOSAL_KINDS = ["task.create", "note.create"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export type ProposalStatus = "pending" | "applied" | "skipped" | "failed";
export type RequiredRole = "member" | "attorney";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const when = z.iso.datetime({ offset: true });

/** A task to create, as the task form would save it. */
export const TaskProposal = z.strictObject({
  title: z.string().trim().min(1, "Give the task a title.").max(300, "Keep the title under 300 characters."),
  notes: z.string().max(5000, "Keep the notes under 5,000 characters.").nullable().optional(),
  dueAt: when.nullable().optional(),
  remindAt: when.nullable().optional(),
  assigneeId: uuid,
});
export type TaskProposal = z.infer<typeof TaskProposal>;

/** A note to write on the client or matter. A marked note (offer, medical, strategy) is about a matter. */
export const NoteProposal = z.strictObject({
  body: z.string().trim().min(1, "Write the note first.").max(20_000, "Keep it under 20,000 characters."),
  marked: z.enum(["offer", "medical", "strategy"]).nullable().optional(),
  mentions: z.array(uuid).max(50).optional(),
});
export type NoteProposal = z.infer<typeof NoteProposal>;

/** What a proposal was drawn from: a row a scoped reader gave, with the revision it had then. */
export const ProposalSource = z.strictObject({
  kind: z.enum(["client", "matter", "note", "activity", "task", "event", "agreement", "record", "record_page", "doc"]),
  id: uuid,
  revision: z.string().min(1).max(40),
});
export type ProposalSource = z.infer<typeof ProposalSource>;

const item = <K extends ProposalKind, P extends z.ZodType>(kind: K, payload: P) =>
  z.strictObject({
    kind: z.literal(kind),
    payload,
    sources: z.array(ProposalSource).max(20).optional(),
    requiredRole: z.enum(["member", "attorney"]).optional(),
  });
export const ProposalItem = z.discriminatedUnion("kind", [item("task.create", TaskProposal), item("note.create", NoteProposal)]);
export type ProposalItem = z.infer<typeof ProposalItem>;

/** `POST /api/workflows/runs`: exactly one of `client` and `matter`. */
export const CreateRunBody = z
  .strictObject({
    client: uuid.optional(),
    matter: uuid.optional(),
    title: z.string().trim().min(1).max(200),
    items: z.array(ProposalItem).min(1).max(50),
  })
  .refine((b) => (b.client === undefined) !== (b.matter === undefined), { message: "Give a client or a matter." });

/** `PATCH /api/workflows/proposals/:id`: the revision read, and the new payload for the proposal's kind. */
export const EditProposalBody = z.strictObject({ revision: z.number().int().min(1), payload: z.record(z.string(), z.unknown()) });

/** `POST /api/workflows/proposals/:id/decisions`: nothing but which revision, which request, and the decision. */
export const DecideBody = z.strictObject({ revision: z.number().int().min(1), requestId: uuid, decision: z.enum(["approve", "skip"]) });

/** The payload for a kind, checked as the form for that record would check it; null when it can't be saved. */
export function parseProposalPayload(kind: ProposalKind, payload: unknown): { ok: true; payload: TaskProposal | NoteProposal } | { ok: false; message: string } {
  const parsed = (kind === "task.create" ? TaskProposal : NoteProposal).safeParse(payload);
  return parsed.success ? { ok: true, payload: parsed.data } : { ok: false, message: parsed.error.issues[0]?.message ?? "That can't be saved." };
}

export interface ReceiptView {
  id: string;
  resultKind: "task" | "note";
  resultId: string;
  revision: number;
}

export interface ProposalView {
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  revision: number;
  requiredRole: RequiredRole;
  /** This member may approve it: their role does, and they work on the matter. */
  canApprove: boolean;
  /** What is proposed now. */
  payload: Record<string, unknown>;
  /** What was first proposed, when a person has edited it since; else null. */
  firstProposed: Record<string, unknown> | null;
  sources: ProposalSource[];
  /** The colleague a task is for, by name. */
  ownerName: string | null;
  failure: string | null;
  receipt: ReceiptView | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface WorkflowRunView {
  id: string;
  title: string;
  clientId: string;
  clientName: string;
  matterId: string | null;
  matterName: string | null;
  createdBy: string | null;
  createdAt: string;
  /** The reader can only view its matter (its client, with no matter), so nothing here is theirs to decide or edit. */
  viewOnly: boolean;
  proposals: ProposalView[];
}

/** What a decision came to. `source_changed`: something it was drawn from changed; read again before deciding. */
export type DecisionOutcome =
  | { outcome: "applied"; replay: boolean; receipt: ReceiptView }
  | { outcome: "skipped"; replay: boolean }
  | { outcome: "failed"; failure: string }
  | { outcome: "source_changed"; sources: { kind: string; id: string }[] };
