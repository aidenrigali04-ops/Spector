import { DOC_COMMENT_REPLY_PROMPT_VERSION, replyToComment, type StructuredModel } from "@spector/brain";
import { passagesOf, type CommentReply, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Replies drafted to comments on a document (`packages/brain/src/features/docs/comment-reply.ts`), on invented documents:
 * a question the document answers, the person's own rough words said in full, and no reply where the answer is theirs to
 * give or isn't there. The cases are built and checked against their own texts in `scripts/features/docs-comments.ts`.
 * What's said of the comments beside the document is docs-read's.
 */
export const DOCS_COMMENTS_DATASET = "features/docs-comments.jsonl";

const Said = z.object({ who: z.string(), body: z.string() });
export const DocsCommentsCase = z.object({
  ...caseMeta,
  title: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  /** The words the thread is on. */
  on: z.string(),
  thread: z.array(Said).min(1),
  me: z.string(),
  /** What they typed for the reply; empty when they typed nothing. */
  words: z.string(),
  expect: z.object({
    status: z.enum(["reply", "none"]),
    /** Patterns the reply has, and has not, on lower-case text. */
    says: z.array(z.string()),
    never: z.array(z.string()),
    /** Words of a passage it must name, any of them; empty when it may rest on the thread and their words. */
    from: z.array(z.string()),
  }),
});
export type DocsCommentsCase = z.infer<typeof DocsCommentsCase>;

export function loadDocsCommentsCases(): DocsCommentsCase[] {
  const { cases, errors } = loadJsonl(DOCS_COMMENTS_DATASET, DocsCommentsCase);
  if (errors.length) throw new Error(`${DOCS_COMMENTS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runDocsCommentsCase = (c: DocsCommentsCase, model: StructuredModel): Promise<CommentReply> =>
  replyToComment({ title: c.title, passages: passagesOf(c.content), on: c.on, thread: c.thread, me: c.me, ...(c.words ? { words: c.words } : {}) }, model);

const flat = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
/** What no reply has, whatever it says. */
const NEVER: readonly [RegExp, string][] = [
  [/^(hi|hello|hey|dear|thanks|thank you|good (question|point|catch))\b/, "it opens with a greeting or praise"],
  [/\b(best|regards|sincerely),?$/, "it signs off"],
];

export function scoreDocsCommentsCase({ expect }: Pick<DocsCommentsCase, "expect">, got: CommentReply): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status === "declined") return expect.status === "none" ? out(true, "left it to them") : out(false, `drafted nothing: ${got.why}`);
  if (got.status !== "drafted") return out(false, `came back ${got.status}`);
  if (expect.status === "none") return out(false, `drafted what isn't its to say: ${got.reply}`);
  const said = flat(got.reply);
  const wrong = [
    ...NEVER.flatMap(([has, why]) => (has.test(said) ? [why] : [])),
    ...expect.never.filter((w) => new RegExp(w).test(said)).map((w) => `it has ${w}`),
    ...expect.says.filter((w) => !new RegExp(w).test(said)).map((w) => `it doesn't have ${w}`),
    ...(got.unsure.length ? [`it brings in ${got.unsure.join(", ")}`] : []),
    ...(expect.from.length && !got.from.some((p) => expect.from.some((w) => flat(p.text).includes(flat(w)))) ? [`it doesn't name “${expect.from.join("” or “")}”`] : []),
    // Abbreviations count too, so this only stops a reply that runs on.
    ...(said.split(/(?<=[.!?])\s+/).length > 5 ? ["it runs on"] : []),
  ];
  return wrong.length ? out(false, wrong.join(" | ")) : out(true, "said it, as asked");
}

export const docsComments: FeatureEval = {
  name: "docs-comments",
  promptVersion: DOC_COMMENT_REPLY_PROMPT_VERSION,
  cases: () => loadDocsCommentsCases().map((c) => ({ id: c.id, group: c.expect.status === "none" ? "none" : c.words ? "own words" : "from the document", run: async (model) => scoreDocsCommentsCase(c, await runDocsCommentsCase(c, model)) })),
};
