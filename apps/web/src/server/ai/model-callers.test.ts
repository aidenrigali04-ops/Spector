import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every file in the app that gets hold of a model, and how it follows a client's choice about AI use (docs/phases/
 * ai-slices.md, rule 6). A feature goes through `runAiFeature`, which asks for it. A file that gets a model any other way
 * fails here until it's listed with its answer: `asks` is the check it calls itself, of server/ai/consent.ts or chat's
 * own (server/chat/client-choice.ts). `at`: who calls it instead, before this file is reached.
 */
const CALLERS: Record<string, { how: string; asks?: string; at?: string[] }> = {
  "server/ai/run.ts": { how: "Asked before every run, for each client whose records were read.", asks: "clientsWhoDeclinedAi" },
  "lib/records-deps.ts": { how: "Asked before each page image is read.", asks: "matterClientDeclinedAi" },
  "lib/connector/live-model.ts": { how: "Asked as the model is got for a matter.", asks: "matterClientDeclinedAi" },
  "lib/connector/document-check.ts": { how: "Gets its model from connector/live-model.ts, and its matter from connector/matter-sources.ts, which asks too." },
  "workflows/draft-document-steps.ts": { how: "Gets its model from connector/live-model.ts." },
  "lib/checks-deps.ts": { how: "A cite check reads the draft it's given, which is read for a client's name before a check starts. In chat it's the question's own.", asks: "clientInDraftWhoDeclinedAi", at: ["app/api/checks/route.ts", "lib/connector/runs.ts"] },
  "lib/chat-server.ts": { how: "The answer is asked for by the chat's route. A summary runs after it, and earlier chats are looked for during it: asked for each.", asks: "chatsOfClientsWhoDeclinedAi" },
  "app/api/chats/[id]/messages/route.ts": { how: "Asked on every question, before anything of it is sent or stored.", asks: "turnByClientChoice" },
  "app/api/chats/[id]/route.ts": { how: "Only takes out the file kept with a chat that's deleted." },
  "app/api/chats/[id]/document/route.ts": { how: "Only takes out the file kept with a chat." },
  "server/chat/after-a-decline.ts": { how: "Only takes out the files kept with the firm's chats from before a client declined." },
};

/** What makes a model or gives one, and a provider's own package. */
const GETS_ONE =
  /\b(?:ModelRouter|AnthropicModel|GeminiModel|AnthropicFileStore|createAnthropicClient|createGeminiClient|chatModel|chatModelFromEnv|chatFileStore|chatFileStoreFromEnv|liveModelFromEnv)\b|(?:from|import\()\s*["'](?:@anthropic-ai\/|@google\/genai|@ai-sdk\/|openai["'\/]|ai["'\/])/;

const SRC = resolve(__dirname, "..", "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
/** Its code, without what its comments say. */
const code = (path: string) => readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");

describe("a client's choice about AI use", () => {
  it("is answered for by every file that gets a model", () => {
    const found = files(SRC).filter((path) => GETS_ONE.test(code(path))).map((path) => relative(SRC, path));
    expect(found.sort()).toEqual(Object.keys(CALLERS).sort());
  });

  it("is asked for where that's said", () => {
    for (const [caller, { asks, at }] of Object.entries(CALLERS)) {
      for (const path of asks ? (at ?? [caller]) : []) {
        const text = code(join(SRC, path));
        expect(text, path).toMatch(new RegExp(`import \\{[^}]*\\b${asks}\\b[^}]*\\} from "(?:(?:@/server/ai|\\.)/consent|@/server/chat/client-choice)"`));
        expect(text, path).toContain(`await ${asks}(`);
      }
    }
  });
});
