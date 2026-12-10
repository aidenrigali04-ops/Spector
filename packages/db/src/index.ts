export type { FirmRole, Queryable, SpectorDb } from "./types";
export { FIRM_ROLE_LABELS } from "./types";
export { applyMigrations, supabaseShimPath } from "./migrate";
export { openLocalDb, spectorDbOver, type LocalDb } from "./local";
export { databaseTarget, DatabaseUrlError, sameDatabase, type DatabaseTarget, type SslMode } from "./connection-url";
export { hostedSql, openHostedDb, spectorDbOverSql, type HostedDbOptions } from "./hosted";
export { findRecall, RECALL_TIE, saveRecalledFrom } from "./repo/recall";
export { isSeedPerson, SEED, SEED_PEOPLE, seedLocalFirm, type SeedPerson } from "./seed";
export { firmsOf, listFirmPeople, listSeedMembers, memberOf, recordSession, type FirmPerson, type MemberRow } from "./repo/members";
export {
  ASSIGNABLE_ROLES,
  cancelTeamInvite,
  changeTeamRole,
  deleteUnusedAccount,
  findAccount,
  inviteTeamMember,
  listTeam,
  MEMBER_ROLES,
  noteInviteResent,
  removeTeamMember,
  TEAM_COPY,
  teamRefusal,
  type MemberRole,
  type TeamMember,
} from "./repo/team";
export { createClient, getClient, isUuid, listClients, type ClientKind, type ClientRow } from "./repo/clients";
export {
  addToTeam,
  createMatter,
  getMatter,
  listMatters,
  removeFromTeam,
  setMatterAccess,
  type MatterAccess,
  type MatterDetail,
  type MatterRow,
  type MatterTeamMember,
  type MatterTeamRole,
  type TeamChange,
} from "./repo/matters";
export { listActivity, type ActivityRow, type AuditAction } from "./repo/activity";
export { LAST_LEAD_COPY, type Actor } from "./repo/errors";
export {
  addMessage,
  ConversationNotFound,
  conversationShares,
  conversationTitle,
  createConversation,
  deleteConversation,
  fileConversation,
  getConversation,
  listChats,
  listConversations,
  markConversation,
  renameConversation,
  setConversationShares,
  type ChatListRow,
  type ChatShares,
  settleAnswer,
  saveSuggestions,
  TITLE_MAX,
  type AssistantMessageContent,
  type ConversationListRow,
  type ConversationRow,
  type MessageContent,
  type MessageRow,
  type StoredAnswer,
  type StoredGeneralAnswer,
  type UserMessageContent,
} from "./repo/conversations";
export {
  chatDocument,
  clearChatDocument,
  deleteConversationWithFiles,
  saveChatDocument,
  type StoredChatDocument,
} from "./repo/conversation-documents";
export {
  addClientNoteFromChat,
  CLIENT_CONTEXT_CHARS_MAX,
  CLIENT_CONTEXT_NOTES_MAX,
  CLIENT_NOTE_BODY_MAX,
  CLIENT_NOTE_TITLE_MAX,
  clientContextFor,
  clientContextIn,
  type ClientNoteFromChat,
} from "./repo/client-notes";
export {
  assistantText,
  buildChatContext,
  CONTEXT_CHECKS_MAX,
  CONTEXT_HISTORY_TURNS,
  CONTEXT_MEMORIES_MAX,
  saveSummary,
  SUMMARIZE_AFTER_CHARS,
  summaryDue,
  type ConversationContext,
  type SummaryDue,
} from "./repo/chat-context";
export {
  addMemory,
  DEFAULT_PREFERENCES,
  deleteMemory,
  getPreferences,
  JURISDICTION_MAX,
  listMemories,
  MEMORY_TEXT_MAX,
  setPreferences,
  type AnswerLength,
  type CitationStyle,
  type MemoryChange,
  type MemoryRow,
  type Preferences,
} from "./repo/memory";
export {
  addFact,
  deleteFact,
  FACT_KINDS,
  FACT_LABEL_MAX,
  FACT_SOURCE_KINDS,
  FACT_SOURCE_REF_MAX,
  FACT_SOURCE_TITLE_MAX,
  FACT_VALUE_MAX,
  listFacts,
  updateFact,
  type FactChange,
  type FactSource,
  type FactSourceKind,
  type FactInput,
  type FactKind,
  type FactRow,
} from "./repo/facts";
export {
  addCheckRun,
  checkRunExists,
  deleteCheckRun,
  fileCheck,
  getCheckRun,
  importLocalCheckRuns,
  listCheckRuns,
  listCheckRunsEndedBefore,
  listCheckRunsRunningBefore,
  listMatterChecks,
  settleCheckRun,
  type CheckActor,
  type CheckRunRow,
  type CheckRunSettlement,
  type CheckRunState,
  type LocalCheckRun,
  type NewCheckRun,
} from "./repo/checks";
export {
  addAnswerFeedback,
  FEEDBACK_REASON_MAX,
  FEEDBACK_SENTENCE_MAX,
  listAnswerFeedback,
  type FeedbackInput,
  type FeedbackRating,
  type FeedbackRow,
} from "./repo/feedback";
export { listWork, recordWork, workLogActorForRun, workLogSink, type WorkRecord, type WorkRow } from "./repo/work-log";
export * from "./stores";
