/**
 * UTBMS task and activity codes: what a corporate client's e-billing system sorts legal work by. A task says what the work
 * was for, an activity what was done. The task sets are the ABA's (litigation, counseling, project, bankruptcy) and the
 * activities are A101 to A112. A phase that has tasks under it (L100, B200) isn't here: a client's system wants the task.
 */

export interface BillingCode {
  code: string;
  label: string;
}

const codes = (list: string): BillingCode[] =>
  list
    .trim()
    .split("\n")
    .map((line) => ({ code: line.trim().slice(0, 4), label: line.trim().slice(5) }));

export type TaskSetId = "litigation" | "counseling" | "project" | "bankruptcy";

export const TASK_SETS: readonly { id: TaskSetId; label: string; codes: readonly BillingCode[] }[] = [
  {
    id: "litigation",
    label: "Litigation",
    codes: codes(`
      L110 Fact investigation and development
      L120 Analysis and strategy
      L130 Experts and consultants
      L140 Document and file management
      L150 Budgeting
      L160 Settlement and non-binding ADR
      L190 Other case assessment and administration
      L210 Pleadings
      L220 Preliminary injunctions and provisional remedies
      L230 Court-mandated conferences
      L240 Dispositive motions
      L250 Other written motions and submissions
      L260 Class action certification and notice
      L310 Written discovery
      L320 Document production
      L330 Depositions
      L340 Expert discovery
      L350 Discovery motions
      L390 Other discovery
      L410 Fact witnesses
      L420 Expert witnesses
      L430 Written motions and submissions for trial
      L440 Other trial preparation and support
      L450 Trial and hearing attendance
      L460 Post-trial motions and submissions
      L470 Enforcement
      L510 Appellate motions and submissions
      L520 Appellate briefs
      L530 Oral argument`),
  },
  {
    id: "counseling",
    label: "Counseling",
    codes: codes(`
      C100 Fact gathering
      C200 Researching law
      C300 Analysis and advice
      C400 Third-party communication`),
  },
  {
    id: "project",
    label: "Project",
    codes: codes(`
      P100 Project administration
      P210 Corporate review
      P220 Tax due diligence
      P230 Environmental due diligence
      P240 Real and personal property
      P250 Employee and labor
      P260 Intellectual property
      P270 Regulatory reviews
      P280 Other due diligence
      P300 Structure, strategy and analysis
      P400 Initial document preparation and filing
      P500 Negotiation, revision and responses
      P600 Completion and closing
      P700 Post-completion and post-closing
      P800 Maintenance and renewal`),
  },
  {
    id: "bankruptcy",
    label: "Bankruptcy",
    codes: codes(`
      B110 Case administration
      B120 Asset analysis and recovery
      B130 Asset disposition
      B140 Relief from stay and adequate protection
      B150 Meetings and communications with creditors
      B160 Fee and employment applications
      B170 Fee and employment objections
      B180 Avoidance action analysis
      B185 Assumption and rejection of leases and contracts
      B190 Other contested matters
      B195 Non-working travel
      B210 Business operations
      B220 Employee benefits and pensions
      B230 Financing and cash collections
      B240 Tax issues
      B250 Real estate
      B260 Board of directors matters
      B310 Claims administration and objections
      B320 Plan and disclosure statement
      B410 General bankruptcy advice and opinions
      B420 Restructurings`),
  },
];

export const ACTIVITY_CODES: readonly BillingCode[] = codes(`
  A101 Plan and prepare for
  A102 Research
  A103 Draft and revise
  A104 Review and analyze
  A105 Communicate within the firm
  A106 Communicate with the client
  A107 Communicate with other outside counsel
  A108 Communicate with others outside
  A109 Appear for and attend
  A110 Manage data and files
  A111 Other
  A112 Travel`);

const TASKS = new Map(TASK_SETS.flatMap((s) => s.codes.map((c) => [c.code, c.label] as const)));
const ACTIVITIES = new Map(ACTIVITY_CODES.map((c) => [c.code, c.label] as const));

export const isTaskCode = (code: string): boolean => TASKS.has(code);
export const isActivityCode = (code: string): boolean => ACTIVITIES.has(code);

/** "L330 Depositions"; a code that isn't in the lists (one brought in from elsewhere) is shown as it is. */
export function billingCodeLabel(code: string): string {
  const label = TASKS.get(code) ?? ACTIVITIES.get(code);
  return label ? `${code} ${label}` : code;
}
