import { AnthropicFileStore } from "../providers/anthropic";
import { MemoryFileStore, type DocumentFileStore } from "../providers/files";
import { fixtureModeEnabled } from "./fixture";
import { storedDocumentText } from "./prompt";

type Env = Record<string, string | undefined>;

/** One in-memory store per process in fixture mode, so a stored reference holds across turns. */
let fixtureStore: MemoryFileStore | undefined;

/**
 * Where a chat's documents are stored, beside `chatModelFromEnv`: fixture mode → the in-memory store (no
 * network); SPECTOR_CHAT_LIVE exactly "true" → the Files API; otherwise null (chat is off).
 */
export function chatFileStoreFromEnv(env: Env = process.env): DocumentFileStore | null {
  if (fixtureModeEnabled(env)) return (fixtureStore ??= new MemoryFileStore());
  if (env.SPECTOR_CHAT_LIVE !== "true") return null;
  return new AnthropicFileStore();
}

/**
 * Stores a chat document's text and answers its reference. The text is stored escaped, exactly as it is sent
 * inline, so the stored file can't close the `<document>` tag it is sent in.
 */
export function storeChatDocument(store: DocumentFileStore, text: string, signal?: AbortSignal): Promise<string> {
  return store.put(storedDocumentText(text), signal);
}
