/*
 * What the estate planning page's sample client owns, and who she wants to have it. Helen Greer is the sample firm's own
 * (components/try): she's settling her brother Walter's estate, and this is her turn.
 */

export const PEOPLE = {
  june: { name: "June", is: "my daughter", full: "June Greer", bye: "Love, Mom" },
  theo: { name: "Theo", is: "my grandson", full: "Theo Greer", bye: "Love, Gran" },
  peter: { name: "Peter", is: "my brother", full: "Peter Greer", bye: "Your sister, Helen" },
  anders: { name: "Anders", is: "my friend", full: "Anders Holm", bye: "Your friend, Helen" },
} as const;
export type Person = keyof typeof PEOPLE;
export const EVERYONE = Object.keys(PEOPLE) as Person[];

export interface Thing {
  id: string;
  /** What the headline calls it: "who gets the …". */
  word: string;
  /** What its tag says. */
  tag: string;
  /** What the will calls it. */
  mine: string;
  /** What she'd write to whoever gets it. */
  yours: string;
  for: Person;
}

/** In the order they hang, which is a loop: the last is beside the first. */
export const THINGS: readonly Thing[] = [
  { id: "piano", word: "piano", tag: "The piano", mine: "my piano", yours: "The piano’s yours. Get it tuned.", for: "june" },
  { id: "truck", word: "truck", tag: "The truck", mine: "my truck", yours: "The truck’s yours. Check the oil.", for: "theo" },
  { id: "recipes", word: "recipe box", tag: "The recipe box", mine: "my recipe box", yours: "The recipe box is yours. Don’t skip the salt.", for: "june" },
  { id: "quilts", word: "quilts", tag: "The quilts", mine: "my quilts", yours: "The quilts are yours. Use them.", for: "june" },
  { id: "house", word: "lake house", tag: "The lake house", mine: "my house on Long Lake", yours: "The lake house is yours. Fix the dock.", for: "june" },
  { id: "fiddle", word: "fiddle", tag: "The fiddle", mine: "my fiddle and its bow", yours: "The fiddle’s yours. Play it loud.", for: "anders" },
  { id: "ring", word: "ring", tag: "Mother’s ring", mine: "my mother’s ring", yours: "Mother’s ring is yours. Wear it.", for: "june" },
  { id: "dog", word: "dog", tag: "Biscuit", mine: "my dog, Biscuit, and $4,000 for his care", yours: "Biscuit’s yours. He likes the window seat.", for: "anders" },
  { id: "watch", word: "watch", tag: "Walter’s watch", mine: "Walter’s watch", yours: "Walter’s watch is yours. Wind it on Sundays.", for: "peter" },
];

/** The nearest way round the loop from where the line stands to a thing's place on it. */
export function along(at: number, to: number, n = THINGS.length): number {
  const step = (((to - at) % n) + n) % n;
  return at + (step > n / 2 ? step - n : step);
}
/** Which thing is in front when the line stands at `at`. */
export const inFront = (at: number, n = THINGS.length) => ((at % n) + n) % n;
