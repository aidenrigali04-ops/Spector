import { CATCH_UP_PARTS, SUMMARY_PARTS } from "@spector/core/messages";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawCatchUp } from "./catch-up";
import type { RawAnswer, RawSummary } from "./read";
import type { RawTasks } from "./tasks";

/**
 * Messages' recordings (`packages/evals/fixtures/features/messages-*.json`). A recording is for a conversation in
 * which someone said the words in `when`, or whose records hold them, and names messages and records by words they hold,
 * not by place. A thread nobody recorded a summary of, or a search nobody recorded an answer to, gets a stand-in made
 * of its own messages.
 */
const RecordedConversation = z.object({
  /** The question, or what was typed in the search box; null for a thread's summary. */
  question: z.string().nullable(),
  when: z.string(),
  found: z.boolean(),
  points: z.array(z.object({ text: z.string(), from: z.array(z.string()), part: z.enum(SUMMARY_PARTS).optional() })),
});
export type RecordedConversation = z.infer<typeof RecordedConversation>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

interface Numbered {
  n: number;
  by: string;
  text: string;
}
/** The messages in a turn, as the prompt numbers them. */
function messagesIn(user: string): Numbered[] {
  const said = user.slice(0, user.lastIndexOf("</conversation>"));
  return [...said.matchAll(/^<m n="(\d+)" by="([^"]*)"[^>]*>([\s\S]*?)<\/m>$/gm)].map((m) => ({
    n: Number(m[1]),
    by: unescaped(m[2]!),
    text: unescaped(m[3]!.replace(/<files>[\s\S]*?<\/files>/g, "")).trim(),
  }));
}

/** The firm's records in a turn, by the numbers the prompt gave them. */
const recordsIn = (user: string) =>
  [...user.slice(user.lastIndexOf("</conversation>")).matchAll(/^<record n="(\d+)" kind="\w+" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), text: unescaped(`${m[2]} ${m[3]}`) }));

export function recordedConversations(recordings: readonly RecordedConversation[]): { messages_ask: RecordedReply; messages_thread: RecordedReply; messages_search: RecordedReply } {
  const found = (user: string, question: string | null) => {
    const given = [...messagesIn(user), ...recordsIn(user)];
    /** The first of them that holds the words: a message before a record. */
    const held = (words: string) => given.filter((it) => plain(it.text).includes(plain(words))).slice(0, 1).map((it) => it.n);
    const recorded = recordings.find((r) => (r.question === null ? question === null : question !== null && plain(r.question) === plain(question)) && held(r.when).length > 0);
    return recorded && { ...recorded, points: recorded.points.map((p) => ({ part: p.part, text: p.text, passages: p.from.flatMap(held) })) };
  };
  const asked = (user: string): RawAnswer | null => {
    const question = unescaped(user.slice(user.lastIndexOf("<question>") + "<question>".length, user.lastIndexOf("</question>")));
    const it = found(user, question);
    return it ? { found: it.found, points: it.points.map(({ text, passages }) => ({ text, passages })) } : null;
  };
  return {
    messages_ask: asked,
    messages_search: (user) => asked(user) ?? { found: true, points: lastSaid(user) },
    messages_thread: (user): RawSummary => {
      const it = found(user, null);
      if (!it) return { decided: [], open: [], said: lastSaid(user) };
      const part = (name: (typeof SUMMARY_PARTS)[number]) => it.points.filter((p) => (p.part ?? "said") === name).map(({ text, passages }) => ({ text, passages }));
      return { decided: part("decided"), open: part("open"), said: part("said") };
    },
  };
}

const STAND_IN_POINTS = 3;
const quoted = (m: Numbered) => ({ text: `${m.by} said: ${m.text.replace(/\s+/g, " ").slice(0, 200)}`, passages: [m.n] });
/** What the last few people said, each pointing to their message: a shape to look at, not a summary. */
const lastSaid = (user: string) =>
  messagesIn(user)
    .filter((m) => m.text)
    .slice(-STAND_IN_POINTS)
    .map(quoted);

const Told = z.array(z.object({ text: z.string(), from: z.array(z.string()) }));
/** What's new in a conversation in which someone said the words in `when`. */
const RecordedNews = z.object({ when: z.string(), asked: Told, decided: Told, changed: Told });
export type RecordedNews = z.infer<typeof RecordedNews>;

/** Each conversation in the turn by its recording, or the last thing said there when it has none. */
export function recordedNews(recordings: readonly RecordedNews[]): RecordedReply {
  return (user): RawCatchUp => ({
    conversations: [...user.matchAll(/<conversation conversation="(\d+)"[\s\S]*?<\/conversation>/g)].flatMap((block) => {
      const messages = messagesIn(block[0]);
      const has = (words: string) => messages.filter((m) => plain(m.text).includes(plain(words)));
      const recorded = recordings.find((r) => has(r.when).length);
      const last = messages.findLast((m) => m.text);
      if (!recorded && !last) return [];
      const [asked, decided, changed] = CATCH_UP_PARTS.map((part) =>
        recorded ? recorded[part].map((p) => ({ text: p.text, passages: p.from.flatMap((words) => has(words).slice(0, 1).map((m) => m.n)) })) : part === "changed" ? [quoted(last!)] : [],
      );
      return [{ conversation: Number(block[1]), asked: asked!, decided: decided!, changed: changed! }];
    }),
  });
}

/** What's to be done in a conversation in which someone said the words in `when`. */
const RecordedTasks = z.object({
  when: z.string(),
  items: z.array(z.object({ text: z.string(), from: z.array(z.string()), owner: z.string().nullable(), due: z.string().nullable(), deadline: z.boolean() })),
});
export type RecordedTasks = z.infer<typeof RecordedTasks>;

/** A conversation nobody recorded has nothing to do in it. */
export function recordedTasks(recordings: readonly RecordedTasks[]): RecordedReply {
  return (user): RawTasks => {
    const messages = messagesIn(user);
    const has = (words: string) => messages.filter((m) => plain(m.text).includes(plain(words)));
    const recorded = recordings.find((r) => has(r.when).length);
    return { items: (recorded?.items ?? []).map(({ from, due, ...item }) => ({ ...item, when: due, passages: from.flatMap((words) => has(words).slice(0, 1).map((m) => m.n)) })) };
  };
}

export const loadRecordedTasks = (): RecordedTasks[] => z.array(RecordedTasks).parse(readRecording("messages-tasks"));
export const loadRecordedNews = (): RecordedNews[] => z.array(RecordedNews).parse(readRecording("messages-catch-up"));
export const loadRecordedConversations = (): RecordedConversation[] => z.array(RecordedConversation).parse(readRecording("messages-read"));
export const loadRecordedSearches = (): RecordedConversation[] => z.array(RecordedConversation).parse(readRecording("messages-search"));

/** What answers in Messages on a local copy. Reads the recordings on first use. */
export function messagesFixtureModel(): FixtureFeatureModel {
  let replies: ReturnType<typeof recordedConversations> | undefined;
  const loaded = () => (replies ??= recordedConversations(loadRecordedConversations()));
  return new FixtureFeatureModel({
    messages_ask: (user) => loaded().messages_ask(user),
    messages_thread: (user) => loaded().messages_thread(user),
    messages_catch_up: (user) => recordedNews(loadRecordedNews())(user),
    messages_search: (user) => recordedConversations(loadRecordedSearches()).messages_search(user),
    messages_tasks: (user) => recordedTasks(loadRecordedTasks())(user),
  });
}
