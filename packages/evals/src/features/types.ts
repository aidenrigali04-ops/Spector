import type { StructuredModel } from "@spector/brain";
import { AI_RECORD_KINDS } from "@spector/core";
import { z } from "zod";
import { LabelBasis } from "../schema";

/** What every case of an AI feature says of itself (docs/phases/ai-slices.md). */
export const caseMeta = {
  id: z.string().min(1),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
};

/** One of the firm's records, as a case gives it. */
export const AiRecordCase = z.object({ kind: z.enum(AI_RECORD_KINDS), title: z.string(), of: z.string(), href: z.string(), text: z.string(), at: z.string().optional() });

/** Patterns to look for in what came back. */
export const PatternList = z.array(z.string().min(1).refine((v) => { try { return Boolean(new RegExp(v)); } catch { return false; } }, "not a pattern"));

export interface FeatureScore {
  pass: boolean;
  /** One line: what was right, or what was wrong. */
  why: string;
  got: unknown;
}

export interface FeatureCase {
  id: string;
  /** What the report counts together ("ask", "summary"). */
  group: string;
  /** Runs the case through the feature's own call and scores what comes back. */
  run: (model: StructuredModel) => Promise<FeatureScore>;
}

/** One AI feature's eval: its cases, and the prompt they're run on. */
export interface FeatureEval {
  /** The feature's name, as SPECTOR_AI_FEATURES has it. */
  name: string;
  promptVersion: string;
  cases: () => FeatureCase[];
}
