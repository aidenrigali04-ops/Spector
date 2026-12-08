/**
 * Where a chat's document is stored once and then sent by reference (brain phase 2, Files API). `put` stores
 * text and answers its reference; `remove` deletes it. A reference is server-side only: never shown, logged,
 * sent to the browser or put in a RunEvent.
 */
export interface DocumentFileStore {
  put(content: string, signal?: AbortSignal): Promise<string>;
  remove(ref: string): Promise<void>;
}

/** The store in fixture mode and tests: in memory, no network. Its references are never a provider's. */
export class MemoryFileStore implements DocumentFileStore {
  readonly #files = new Map<string, string>();
  #next = 0;

  async put(content: string): Promise<string> {
    const ref = `fixture-file-${++this.#next}`;
    this.#files.set(ref, content);
    return ref;
  }

  async remove(ref: string): Promise<void> {
    this.#files.delete(ref);
  }

  /** What a reference holds (tests). */
  get(ref: string): string | undefined {
    return this.#files.get(ref);
  }

  get size(): number {
    return this.#files.size;
  }
}
