/** "Marcus Hale" is Marcus; "Dr. Hale" stays Dr. Hale. */
export const firstName = (name: string): string => {
  const whole = name.trim();
  const first = whole.split(/\s+/)[0]!;
  return first.endsWith(".") ? whole : first;
};

/** "Marcus Hale and Jordan Pike". */
export const listed = (names: readonly string[]): string => new Intl.ListFormat("en").format(names);
