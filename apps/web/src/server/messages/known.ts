/**
 * What the live stream has met lately. Its reads overlap, so each brings some things again: one stays known until the
 * reads have gone `forMs` without bringing it, however long that takes.
 */
export function lately(forMs: number, now: () => number = Date.now) {
  const at = new Map<string, number>();
  return {
    has: (key: string): boolean => at.has(key),
    /** Whether this is the first time it's met. */
    meet(key: string): boolean {
      const known = at.has(key);
      at.set(key, now());
      return !known;
    },
    forget(): void {
      for (const [key, last] of at) if (now() - last > forMs) at.delete(key);
    },
  };
}
