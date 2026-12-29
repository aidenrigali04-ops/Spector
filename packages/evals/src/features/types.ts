import type { StructuredModel } from "@spector/brain";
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
