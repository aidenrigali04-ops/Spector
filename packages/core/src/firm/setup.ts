/**
 * The guided setup a firm's owner walks through in their first session, in order. Whether a step is done is
 * never stored: the database works it out from the firm's own data (`public.firm_setup`).
 */
export const SETUP_STEPS = [
  { id: "profile", title: "Firm profile", blurb: "Who the firm is, where it practices and how it bills." },
  { id: "brand", title: "Brand kit", blurb: "The logo, colour and font clients see." },
  { id: "data", title: "Bring in your clients", blurb: "Import clients and people from a spreadsheet." },
  { id: "team", title: "Invite your team", blurb: "Add colleagues and choose who sees new matters." },
] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number]["id"];

export interface SetupStep {
  id: SetupStepId;
  title: string;
  blurb: string;
  done: boolean;
}

export interface SetupProgress {
  steps: SetupStep[];
  doneCount: number;
  total: number;
  complete: boolean;
  /** The first step not done yet, or null when all are. */
  next: SetupStepId | null;
}

const IDS: readonly string[] = SETUP_STEPS.map((s) => s.id);

export function isSetupStep(id: string): id is SetupStepId {
  return IDS.includes(id);
}

export function setupProgress(done: Record<SetupStepId, boolean>): SetupProgress {
  const steps = SETUP_STEPS.map((s) => ({ ...s, done: done[s.id] }));
  const doneCount = steps.filter((s) => s.done).length;
  return {
    steps,
    doneCount,
    total: steps.length,
    complete: doneCount === steps.length,
    next: steps.find((s) => !s.done)?.id ?? null,
  };
}

export function stepAfter(id: SetupStepId): SetupStepId | null {
  return SETUP_STEPS[IDS.indexOf(id) + 1]?.id ?? null;
}

export function stepBefore(id: SetupStepId): SetupStepId | null {
  const at = IDS.indexOf(id);
  return at > 0 ? SETUP_STEPS[at - 1]!.id : null;
}
