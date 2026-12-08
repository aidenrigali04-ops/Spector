import { randomBytes } from "node:crypto";

/**
 * Where a chat's document is stored once and then sent by reference (brain phase 2, Files API). `put` stores
 * text and answers its reference; `remove` deletes it; `exists` says whether the reference still holds a file
 * (false once it is gone: deleted elsewhere, or stored under another account). A reference is server-side only:
 * never shown, logged, sent to the browser or put in a RunEvent.
 */
export interface DocumentFileStore {
  put(content: string, signal?: AbortSignal): Promise<string>;
  remove(ref: string): Promise<void>;
  exists(ref: string, signal?: AbortSignal): Promise<boolean>;
}

/**
 * The store in fixture mode and tests: in memory, no network. Its references have a provider-like shape and are
 * random, so a test that looks for a leaked reference looks for the real shape, and two processes sharing a
 * local database never issue the same one.
 */
export class MemoryFileStore implements DocumentFileStore {
  readonly #files = new Map<string, string>();

  async put(content: string): Promise<string> {
    const ref = `file_${randomBytes(12).toString("hex")}`;
    this.#files.set(ref, content);
    return ref;
  }

  async remove(ref: string): Promise<void> {
    this.#files.delete(ref);
  }

  async exists(ref: string): Promise<boolean> {
    return this.#files.has(ref);
  }

  /** What a reference holds (tests). */
  get(ref: string): string | undefined {
    return this.#files.get(ref);
  }

  get size(): number {
    return this.#files.size;
  }
}
