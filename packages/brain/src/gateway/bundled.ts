/**
 * Recordings that ship with the app. Static imports, so every bundler includes them. To ship a
 * recording made with SPECTER_AI_RECORD=1, commit its file in packages/brain/recordings and add it here.
 */
import testCallV1 from "../../recordings/test_call@1.json";

export const BUNDLED_RECORDINGS: readonly unknown[] = [testCallV1];
