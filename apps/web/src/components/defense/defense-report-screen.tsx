import { connection } from "next/server";
import { notFound } from "next/navigation";
import { chatWorkPurposes, getConversation, isUuid, listFacts, listFactVersions } from "@spector/db";
import { chatOn } from "@/lib/chat-server";
import { firmDbFromEnv } from "@/lib/db";
import { answerWork, buildDefenseReport, START_GRACE_MS, type DefenseFact } from "@/lib/defense-report";
import { siteUrl } from "@/lib/env";
import { pagesNow } from "@/lib/record-readings-server";
import { errorSummary } from "@/lib/error-summary";
import { currentMember } from "@/lib/member";
import { getViewer } from "@/server/viewer";
import { DefenseReportView } from "./defense-report-view";

type Env = Record<string, string | undefined>;

/** The matter's facts with their history, retired ones included: an old answer is shown from the version it read. */
async function matterFacts(db: Parameters<typeof listFacts>[0], member: Parameters<typeof listFacts>[1], matterId: string): Promise<DefenseFact[]> {
  const [facts, versions] = await Promise.all([listFacts(db, member, matterId, { retired: true }), listFactVersions(db, member, matterId)]);
  return facts.map((f) => ({
    id: f.id,
    label: f.label,
    value: f.value,
    approvedByName: f.approvedByName,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
    versionId: f.versionId,
    classification: f.classification,
    retired: f.retiredAt !== null,
    versions: versions.filter((v) => v.factId === f.id),
  }));
}

const latest = (a: string, b: string | undefined) => (b !== undefined && Date.parse(b) > Date.parse(a) ? b : a);

/**
 * `/chats/<id>/report/<messageId>` (server, request-time): a member, then the chat as they may read it, then the
 * answer in it. A visitor, an unknown id, a chat they can't read (another member's, or behind a matter's wall) and
 * a message that isn't an answer all read the same: not found. The AI used is the work log's rows for this chat
 * from the question until the next one (`answerWork`): for a chat shared with the member too, as times and
 * purposes only (`chatWorkPurposes`).
 */
export async function DefenseReportScreen({ params, env = process.env }: { params: Promise<{ id: string; messageId: string }>; env?: Env }) {
  await connection();
  if (!chatOn(env)) notFound();
  const member = await currentMember();
  if (!member) notFound();
  const { id, messageId } = await params;
  if (!isUuid(id) || !isUuid(messageId)) notFound();
  const db = await firmDbFromEnv(env);
  if (!db) notFound();
  const chat = await getConversation(db, member, id);
  if (!chat) notFound();
  const at = chat.messages.findIndex((m) => m.id === messageId && m.role === "assistant");
  if (at < 0) notFound();
  const asked = chat.messages.slice(0, at).findLast((m) => m.role === "user");
  const next = chat.messages.slice(at + 1).find((m) => m.role === "user");
  const question = (asked?.content as { text?: unknown } | undefined)?.text;
  // A call's time is when it started, and reading the question can start before the question is saved: so the
  // window opens a little before it, never before the message ahead of it.
  const before = asked ? chat.messages[chat.messages.indexOf(asked) - 1] : undefined;
  const since = asked ? latest(new Date(Date.parse(asked.createdAt) - START_GRACE_MS).toISOString(), before?.createdAt) : undefined;

  const [facts, work, pages] = await Promise.all([
    // A failed read is said as one (null), never as facts that were deleted.
    chat.matterId
      ? matterFacts(db, member, chat.matterId).catch((err: unknown) => {
          console.error("Reading a matter's facts for its Defense Report failed", errorSummary(err));
          return null;
        })
      : [],
    // A failed read is said as one, never as "no AI calls" (the chat itself was readable just above).
    chatWorkPurposes(db, member, id, { ...(since ? { since } : {}), ...(next ? { until: next.createdAt } : {}) }).catch((err: unknown) => {
      console.error("Reading a chat's AI calls for its Defense Report failed", errorSummary(err));
      return null;
    }),
    // The quoted record pages as they read now: a page corrected or compared since changes what the report may say.
    pagesNow(db, member, [chat.messages[at]!.content]),
  ]);
  const report = buildDefenseReport({
    question: typeof question === "string" ? question : "",
    matterName: chat.matterName,
    askedAt: asked?.createdAt ?? null,
    content: chat.messages[at]!.content,
    facts,
    work: work === null ? null : answerWork(work, asked?.createdAt ?? null, next?.createdAt ?? null),
    origin: siteUrl(env) ?? "",
    timeZone: (await getViewer()).firm.timezone,
    ...(pages === undefined ? {} : { pages }),
  });
  if (!report) notFound();
  return <DefenseReportView report={report} chatId={id} />;
}
