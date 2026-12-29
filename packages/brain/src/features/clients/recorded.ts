import { BRIEF_PARTS, CONTACT_ROLES, OPS_BY_TYPE, type Op } from "@spector/core";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawClientBrief } from "./brief";
import type { RawClientCleanup } from "./cleanup";
import type { RawClientFilters } from "./filters";
import type { RawClientLog } from "./log";
import type { RawClientPaste } from "./paste";

/**
 * Clients' recordings (`packages/evals/fixtures/features/clients-*.json`). A brief is found by whose page it is, and
 * names records by words they hold, not by place: a sentence whose records aren't all in what was given is left out of
 * the reply, so a record the person couldn't read can't come back from here.
 */
const RecordedBrief = z.object({ about: z.string(), points: z.array(z.object({ part: z.enum(BRIEF_PARTS), text: z.string(), from: z.array(z.string()) })) });
export type RecordedBrief = z.infer<typeof RecordedBrief>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&");

const recordsIn = (user: string) =>
  [...user.matchAll(/^<record n="(\d+)" kind="\w+" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), title: unescaped(m[2]!), kind: m[0].match(/kind="(\w+)"/)![1]!, text: unescaped(`${m[2]} ${m[3]}`) }));

const STAND_IN_KINDS = new Set(["event", "task", "waiting", "promise"]);
const STAND_IN_POINTS = 2;

export function recordedBriefs(recordings: readonly RecordedBrief[]): RecordedReply {
  return (user): RawClientBrief => {
    const given = recordsIn(user);
    const about = unescaped(user.match(/<brief about="([^"]*)"/)?.[1] ?? "");
    const recorded = recordings.find((r) => plain(about).includes(plain(r.about)));
    if (!recorded) {
      // A page nobody recorded a brief of: what's on it by name, a shape to look at and not a brief.
      const own = given.filter((r) => STAND_IN_KINDS.has(r.kind)).slice(0, STAND_IN_POINTS);
      return { next: own.map((r) => ({ text: `${r.title}.`, passages: [r.n] })), waiting: [], changed: [] };
    }
    const part = (name: (typeof BRIEF_PARTS)[number]) =>
      recorded.points.flatMap((p) => {
        const passages = p.from.map((words) => given.find((r) => plain(r.text).includes(plain(words)))?.n);
        return p.part === name && passages.every((n) => n !== undefined) ? [{ text: p.text, passages: passages as number[] }] : [];
      });
    return { next: part("next"), waiting: part("waiting"), changed: part("changed") };
  };
}

/** Notes as they're logged are found by words in them. Lines are named by words they hold, and a field by whose it is and its label. */
const RecordedLog = z.object({
  when: z.string(),
  note: z.array(z.object({ text: z.string(), from: z.array(z.string()) })),
  tasks: z.array(z.object({ text: z.string(), from: z.array(z.string()), words: z.string().optional(), who: z.string().nullable(), due: z.string().nullable(), whose: z.enum(["firm", "client"]) })),
  fields: z.array(z.object({ of: z.string(), label: z.string(), from: z.string(), words: z.string(), option: z.string().optional() })),
});
export type RecordedLog = z.infer<typeof RecordedLog>;

/** Notes nobody recorded are written out as they stand, a line at a time: a shape to look at. */
export function recordedLogs(recordings: readonly RecordedLog[]): RecordedReply {
  return (user): RawClientLog => {
    const lines = [...user.matchAll(/^<p n="(\d+)">([\s\S]*?)<\/p>$/gm)].map((m) => ({ n: Number(m[1]), text: unescaped(m[2]!) }));
    const listed = [...user.matchAll(/^<field n="(\d+)" of="([^"]*)" label="([^"]*)"/gm)].map((m) => ({ n: Number(m[1]), of: unescaped(m[2]!), label: unescaped(m[3]!) }));
    const held = (words: string) => lines.find((l) => plain(l.text).includes(plain(words)));
    const recorded = recordings.find((r) => held(r.when));
    if (!recorded) return { note: lines.map((l) => ({ text: `${l.text.charAt(0).toUpperCase()}${l.text.slice(1).replace(/(?<![.!?])$/, ".")}`, passages: [l.n] })), tasks: [], fields: [] };
    const resting = <T extends { from: string[] }>(points: readonly T[]) =>
      points.flatMap((point) => {
        const from = point.from.map(held);
        return from.every((l) => l !== undefined) ? [{ point, lines: from as { n: number; text: string }[] }] : [];
      });
    return {
      note: resting(recorded.note).map(({ point, lines: its }) => ({ text: point.text, passages: its.map((l) => l.n) })),
      tasks: resting(recorded.tasks).map(({ point: { text, words, who, due, whose }, lines: its }) => ({ text, passages: its.map((l) => l.n), words: words ?? its[0]!.text, who, when: due, whose })),
      fields: recorded.fields.flatMap(({ of, label, from, words, option }) => {
        const [field, line] = [listed.find((f) => plain(f.of) === plain(of) && plain(f.label) === plain(label)), held(from)];
        return field && line ? [{ field: field.n, passage: line.n, words, option: option ?? null }] : [];
      }),
    };
  };
}

/** Something pasted is found by words in it, and by what was being added. A part is named by words it holds, and a field by its label. */
const RecordedPaste = z.object({
  kind: z.enum(["client", "person"]),
  when: z.string(),
  records: z.array(z.array(z.object({ label: z.string(), from: z.string(), words: z.string(), option: z.string().optional() }))),
});
export type RecordedPaste = z.infer<typeof RecordedPaste>;

/** Something nobody recorded gives nobody. */
export function recordedPastes(recordings: readonly RecordedPaste[]): RecordedReply {
  return (user): RawClientPaste => {
    const kind = user.match(/<pasted kind="(\w+)"/)?.[1];
    const parts = [...user.matchAll(/^<p n="(\d+)">([\s\S]*?)<\/p>$/gm)].map((m) => ({ n: Number(m[1]), text: unescaped(m[2]!) }));
    const listed = [...user.matchAll(/^<field n="(\d+)" of="[^"]*" label="([^"]*)"/gm)].map((m) => ({ n: Number(m[1]), label: unescaped(m[2]!) }));
    const held = (words: string) => parts.find((p) => plain(p.text).includes(plain(words)));
    const recorded = recordings.find((r) => r.kind === kind && held(r.when));
    return {
      records: (recorded?.records ?? []).map((fields) => ({
        fields: fields.flatMap(({ label, from, words, option }) => {
          const [field, part] = [listed.find((f) => plain(f.label) === plain(label)), held(from)];
          return field && part ? [{ field: field.n, passage: part.n, words, option: option ?? null }] : [];
        }),
      })),
    };
  };
}

/** Words for a list are found by what was typed, and a filter by its label. */
const RecordedFilters = z.object({
  of: z.enum(["clients", "people", "matters"]),
  when: z.string(),
  groups: z.array(z.array(z.object({ label: z.string(), op: z.enum([...new Set(Object.values(OPS_BY_TYPE).flat())] as [Op, ...Op[]]), values: z.array(z.string()), words: z.string() }))),
  left: z.array(z.string()),
});
export type RecordedFilters = z.infer<typeof RecordedFilters>;

/** Words nobody recorded make no filters. */
export function recordedFilters(recordings: readonly RecordedFilters[]): RecordedReply {
  return (user): RawClientFilters => {
    const of = user.match(/<list of="(\w+)"/)?.[1];
    const typed = plain(unescaped(user.match(/<words>([\s\S]*?)<\/words>/)?.[1] ?? ""));
    const listed = [...user.matchAll(/^<filter n="(\d+)" label="([^"]*)"/gm)].map((m) => ({ n: Number(m[1]), label: unescaped(m[2]!) }));
    const recorded = recordings.find((r) => r.of === of && typed.includes(plain(r.when)));
    return {
      groups: (recorded?.groups ?? []).map((conditions) => ({
        conditions: conditions.flatMap(({ label, ...c }) => {
          const filter = listed.find((f) => plain(f.label) === plain(label));
          return filter ? [{ filter: filter.n, ...c }] : [];
        }),
      })),
      left: recorded?.left ?? [],
    };
  };
}

/** Look-alikes are found by what they're called: a pair by its two names, a company as written, a job by its title. */
const RecordedCleanup = z.object({
  pairs: z.array(z.object({ names: z.tuple([z.string(), z.string()]), why: z.string() })),
  companies: z.array(z.string()),
  jobs: z.array(z.object({ title: z.string(), role: z.enum(CONTACT_ROLES) })),
});
export type RecordedCleanup = z.infer<typeof RecordedCleanup>;

/** What nobody recorded isn't the same, and says no role. */
export function recordedCleanup(recorded: RecordedCleanup): RecordedReply {
  return (user): RawClientCleanup => {
    const given = (tag: string, attribute: string) => [...user.matchAll(new RegExp(`^<${tag} n="(\\d+)"[^\\n]*? ${attribute}="([^"]*)"`, "gm"))].map((m) => ({ n: Number(m[1]), is: plain(unescaped(m[2]!)) }));
    const pairs = [...user.matchAll(/^<pair n="(\d+)"[^>]*><one name="([^"]*)"[^>]*\/><one name="([^"]*)"/gm)].map((m) => ({ n: Number(m[1]), names: [m[2]!, m[3]!].map((x) => plain(unescaped(x))).sort().join("|") }));
    return {
      pairs: recorded.pairs.flatMap(({ names, why }) => pairs.filter((p) => p.names === names.map(plain).sort().join("|")).map(({ n }) => ({ n, why }))),
      companies: given("company", "written").flatMap(({ n, is }) => (recorded.companies.some((c) => plain(c) === is) ? [n] : [])),
      jobs: given("job", "title").flatMap(({ n, is }) => {
        const role = recorded.jobs.find((j) => plain(j.title) === is)?.role;
        return role ? [{ n, role }] : [];
      }),
    };
  };
}

export const loadRecordedCleanup = (): RecordedCleanup => RecordedCleanup.parse(readRecording("clients-cleanup"));
export const loadRecordedFilters = (): RecordedFilters[] => z.array(RecordedFilters).parse(readRecording("clients-filters"));
export const loadRecordedLogs = (): RecordedLog[] => z.array(RecordedLog).parse(readRecording("clients-log"));
export const loadRecordedPastes = (): RecordedPaste[] => z.array(RecordedPaste).parse(readRecording("clients-paste"));
export const loadRecordedBriefs = (): RecordedBrief[] => z.array(RecordedBrief).parse(readRecording("clients-brief"));

/** What answers in Clients on a local copy. Reads the recordings on first use. */
export function clientsFixtureModel(): FixtureFeatureModel {
  let brief: RecordedReply | undefined;
  let log: RecordedReply | undefined;
  let paste: RecordedReply | undefined;
  let filters: RecordedReply | undefined;
  let cleanup: RecordedReply | undefined;
  return new FixtureFeatureModel({
    clients_brief: (user) => (brief ??= recordedBriefs(loadRecordedBriefs()))(user),
    clients_log: (user) => (log ??= recordedLogs(loadRecordedLogs()))(user),
    clients_paste: (user) => (paste ??= recordedPastes(loadRecordedPastes()))(user),
    clients_filters: (user) => (filters ??= recordedFilters(loadRecordedFilters()))(user),
    clients_cleanup: (user) => (cleanup ??= recordedCleanup(loadRecordedCleanup()))(user),
  });
}
