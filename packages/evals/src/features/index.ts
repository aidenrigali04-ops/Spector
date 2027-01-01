import { agreementsDraft } from "./agreements-draft";
import { agreementsFill } from "./agreements-fill";
import { agreementsImprove } from "./agreements-improve";
import { agreementsReword } from "./agreements-reword";
import { agreementsProofread } from "./agreements-proofread";
import { agreementsWrite } from "./agreements-write";
import { calendarCreate } from "./calendar-create";
import { calendarPrep } from "./calendar-prep";
import { calendarWeek } from "./calendar-week";
import { clientsBrief } from "./clients-brief";
import { clientsCleanup } from "./clients-cleanup";
import { clientsFilters } from "./clients-filters";
import { clientsFollowUp } from "./clients-follow-up";
import { clientsLog } from "./clients-log";
import { clientsNextStep } from "./clients-next-step";
import { clientsPaste } from "./clients-paste";
import { docsDraft } from "./docs-draft";
import { docsProofread } from "./docs-proofread";
import { docsFindings } from "./docs-findings";
import { docsFill } from "./docs-fill";
import { docsTranslate } from "./docs-translate";
import { docsHandOn } from "./docs-hand-on";
import { docsComments } from "./docs-comments";
import { docsRecords } from "./docs-records";
import { invoicesNarratives } from "./invoices-narratives";
import { invoicesDraft } from "./invoices-draft";
import { invoicesPrebill } from "./invoices-prebill";
import { invoicesTime } from "./invoices-time";
import { docsRead } from "./docs-read";
import { docsRewrite } from "./docs-rewrite";
import { docsWrite } from "./docs-write";
import { meetingsRead } from "./meetings-read";
import { meetingsRecap } from "./meetings-recap";
import { meetingsTasks } from "./meetings-tasks";
import { messagesCatchUp } from "./messages-catch-up";
import { messagesRead } from "./messages-read";
import { messagesSearch } from "./messages-search";
import { messagesTasks } from "./messages-tasks";
import type { FeatureEval, FeatureScore } from "./types";
import { tablesFill } from "./tables-fill";

export * from "./types";

/** Every AI feature with an eval, by the name of its switch. A new feature adds its own here. */
export const FEATURE_EVALS: Readonly<Record<string, FeatureEval>> = {
  [docsRead.name]: docsRead,
  [docsRewrite.name]: docsRewrite,
  [docsWrite.name]: docsWrite,
  [docsDraft.name]: docsDraft,
  [docsProofread.name]: docsProofread,
  [docsTranslate.name]: docsTranslate,
  [docsHandOn.name]: docsHandOn,
  [docsComments.name]: docsComments,
  [messagesRead.name]: messagesRead,
  [messagesCatchUp.name]: messagesCatchUp,
  [messagesSearch.name]: messagesSearch,
  [messagesTasks.name]: messagesTasks,
  [meetingsRead.name]: meetingsRead,
  [meetingsTasks.name]: meetingsTasks,
  [meetingsRecap.name]: meetingsRecap,
  [clientsBrief.name]: clientsBrief,
  [docsFindings.name]: docsFindings,
  [docsRecords.name]: docsRecords,
  [docsFill.name]: docsFill,
  [agreementsReword.name]: agreementsReword,
  [agreementsWrite.name]: agreementsWrite,
  [agreementsProofread.name]: agreementsProofread,
  [agreementsImprove.name]: agreementsImprove,
  [agreementsFill.name]: agreementsFill,
  [agreementsDraft.name]: agreementsDraft,
  [clientsLog.name]: clientsLog,
  [clientsFollowUp.name]: clientsFollowUp,
  [clientsNextStep.name]: clientsNextStep,
  [clientsPaste.name]: clientsPaste,
  [clientsFilters.name]: clientsFilters,
  [clientsCleanup.name]: clientsCleanup,
  [invoicesNarratives.name]: invoicesNarratives,
  [invoicesPrebill.name]: invoicesPrebill,
  [calendarCreate.name]: calendarCreate,
  [calendarPrep.name]: calendarPrep,
  [calendarWeek.name]: calendarWeek,
  [invoicesTime.name]: invoicesTime,
  [invoicesDraft.name]: invoicesDraft,
  [tablesFill.name]: tablesFill,
};

export interface FeatureOutcome extends FeatureScore {
  caseId: string;
  group: string;
}

/** The run's report. No gate is set on it: the owner reads it before a feature is switched on. */
export function renderFeatureMarkdown(feature: string, outcomes: readonly FeatureOutcome[], run: { promptVersion: string; ranAt: string; usd: number }): string {
  const groups = [...new Set(outcomes.map((o) => o.group))];
  const failed = outcomes.filter((o) => !o.pass);
  return [
    `# ${feature}`,
    "",
    `Prompt ${run.promptVersion}, run ${run.ranAt}, cost $${run.usd.toFixed(4)}. ${outcomes.length} constructed cases, confirmed by construction. No gate is set on them.`,
    "",
    "| Kind | Passed |",
    "|---|---|",
    ...groups.map((g) => `| ${g} | ${outcomes.filter((o) => o.group === g && o.pass).length} of ${outcomes.filter((o) => o.group === g).length} |`),
    "",
    failed.length ? "## Cases that failed" : "Every case passed.",
    ...failed.map((o) => `- **${o.caseId}**: ${o.why}`),
    "",
  ].join("\n");
}
