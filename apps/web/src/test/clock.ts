/**
 * Runs a test file as if it were another moment: `new Date()` and `Date.now()` are moved there and go on ticking.
 * The local database reads the same clock, so its `now()` moves too, as long as this is called before it opens.
 */
export function startClockAt(iso: string): void {
  const Real = globalThis.Date;
  const ahead = Real.parse(iso) - Real.now();
  globalThis.Date = class extends Real {
    constructor(...args: unknown[]) {
      super(...((args.length ? args : [Real.now() + ahead]) as [number]));
    }
    static override now() {
      return Real.now() + ahead;
    }
  } as DateConstructor;
}
