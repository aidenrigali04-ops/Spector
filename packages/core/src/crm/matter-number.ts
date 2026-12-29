/*
 * The number a client's next matter would take. Firms number matters their own way: by client ("1001.015"), across the
 * firm ("1042", "2026-0032", "0032-26"), or by practice or initials ("LIT-0042"). What's offered goes on as the firm's
 * latest numbers do, and nothing is offered where only a person knows what comes next. It's a suggestion: the person can
 * always type another.
 */

/** A matter as its number tells it: whose it is, and the number. */
export interface NumberedMatter {
  client: string;
  number: string;
}

export interface SuggestedNumber {
  number: string;
  /** Whose numbering it follows: the client's own ("1001.015"), or the one the firm's clients share ("2026-0032"). */
  follows: "client" | "firm";
}

/** A number read as a count: what it's counted among (`series`), and in which year, where it says one. */
interface Reading {
  client: string;
  series: string;
  year: number | null;
  count: bigint;
  width: number;
  /** The number around its count and its year. */
  write: (count: string, year: number | null) => string;
}

/** How far back the firm's habits are read. */
const LATELY = 20;

const LETTERS = /\p{L}+/gu;
const isYear = (digits: string) => /^(?:19|20)\d\d$/.test(digits);

/** A number's pieces, text and digits in turn ("LIT-", "2026", "-", "0044"). Null for one that doesn't end in digits. */
function piecesOf(number: string): string[] | null {
  const pieces = number.trim().split(/(\d+)/);
  return pieces.length > 1 && pieces.pop() === "" ? pieces : null;
}

/** Where a number's count and its year may be, the likeliest first. Its only digits are its count, never a year. */
function placesIn(pieces: string[], yearLast: boolean): { count: number; year: number }[] {
  const last = pieces.length - 1;
  const others = pieces.flatMap((_, i) => (i % 2 && i !== last ? [i] : []));
  // A year in full first, then two digits.
  const first = others.find((i) => isYear(pieces[i]!)) ?? others.find((i) => pieces[i]!.length === 2);
  return [
    ...(yearLast && others.length && (isYear(pieces[last]!) || pieces[last]!.length === 2) ? [{ count: others.at(-1)!, year: last }] : []),
    ...(first === undefined ? [] : [{ count: last, year: first }]),
  ];
}

/** Whether two digits are years: most of the latest lead up to this one or the last without a gap, as the offices "10-" and "20-" don't. */
function leadUpTo(now: number, lately: number[]): boolean {
  let year = lately.includes(now) ? now : now - 1;
  let among = 0;
  for (; lately.includes(year); year--) among += lately.filter((y) => y === year).length;
  return among * 2 >= lately.length;
}

/** Everything around the count and the year, as one key. */
const around = (pieces: string[], count: number, year: number, text = (piece: string) => piece) =>
  pieces.map((piece, i) => (i === count ? "#" : i === year ? "Y" : text(piece))).join("|");

/**
 * The firm's numbers, read one way: the year before the count, or after it where it can be; and what stands in letters
 * (a practice, a lawyer's initials) each with a count of its own, or all sharing one.
 */
function readings(matters: NumberedMatter[], now: number, way: { yearLast: boolean; oneCount: boolean }): (Reading | null)[] {
  const split = matters.map(({ client, number }) => {
    const pieces = piecesOf(number);
    if (!pieces) return null;
    const places = placesIn(pieces, way.yearLast).map((place) => {
      const digits = pieces[place.year]!;
      return {
        ...place,
        // Two digits are this century's.
        says: Number(digits) + (digits.length === 2 ? Math.floor(now / 100) * 100 : 0),
        // Numbers that look alike, whatever their letters and digits say.
        form: `${digits.length} ${around(pieces, place.count, place.year, (piece) => piece.replace(LETTERS, "a").replace(/\d+/, "0"))}`,
      };
    });
    return { client, pieces, places };
  });

  // What looks like a year is one where clients share it: a client's own number can look like one ("2004.001").
  const forms = new Map<string, { years: Map<number, Set<string>>; lately: number[] }>();
  for (const s of split)
    for (const { form, says } of s?.places ?? []) {
      const seen = forms.get(form) ?? forms.set(form, { years: new Map(), lately: [] }).get(form)!;
      seen.years.set(says, (seen.years.get(says) ?? new Set()).add(s!.client));
      seen.lately = [...seen.lately, says].slice(-LATELY);
    }
  const only = new Set(matters.map((m) => m.client)).size === 1;
  const byYear = new Set(
    [...forms].flatMap(([form, { years, lately }]) => {
      const shared = [...years.values()].filter((clients) => clients.size > 1).length * 2 >= years.size || (only && !/[a0]/.test(form.slice(2)));
      return shared && (form.startsWith("4 ") || leadUpTo(now, lately)) ? [form] : [];
    }),
  );

  return split.map((s) => {
    if (!s) return null;
    const { client, pieces } = s;
    const dated = s.places.find((place) => byYear.has(place.form));
    const { count, year } = dated ?? { count: pieces.length - 1, year: -1 };
    return {
      client,
      series: around(pieces, count, year, way.oneCount ? (piece) => piece.replace(LETTERS, "a") : undefined),
      year: dated?.says ?? null,
      count: BigInt(pieces[count]!),
      width: pieces[count]!.length,
      write: (digits, to) => pieces.map((piece, i) => (i === count ? digits : i === year ? String(to).slice(-piece.length) : piece)).join(""),
    };
  });
}

/** How many of the firm's latest numbers are the next after the one before them, or the first of a year. */
function goingOn(read: (Reading | null)[]): number {
  const before = new Map<string, bigint>();
  let going = 0;
  read.forEach((r, i) => {
    if (!r) return;
    const last = before.get(`${r.series} ${r.year}`) ?? (r.year === null ? undefined : BigInt(0));
    if (last !== undefined && r.count === last + BigInt(1) && i >= read.length - LATELY) going += 1;
    before.set(`${r.series} ${r.year}`, r.count);
  });
  return going;
}

/** The latest number in the series most of them are in; on a tie, in the latest one's. */
function usual(read: Reading[]): Reading | undefined {
  const times = new Map<string, number>();
  for (const r of read) times.set(r.series, (times.get(r.series) ?? 0) + 1);
  const most = [...times.values()].reduce((a, b) => Math.max(a, b), 0);
  return read.findLast((r) => times.get(r.series) === most);
}

/** Whether clients new to the firm take the next number of a series that's there, as a rule, or begin one of their own. */
function newcomersJoin(read: Reading[]): boolean {
  const clients = new Set<string>();
  const series = new Set<string>();
  const joined: boolean[] = [];
  for (const r of read) {
    if (clients.size && !clients.has(r.client)) joined.push(series.has(r.series));
    clients.add(r.client);
    series.add(r.series);
  }
  // One client so far: the numbering is the firm's when it says nothing but the year and the count.
  if (!joined.length) return [...series].every((s) => !/[\p{L}\d]/u.test(s.replace("Y", "")));
  const lately = joined.slice(-LATELY);
  return lately.filter(Boolean).length * 2 >= lately.length;
}

/**
 * The number for a client's next matter this year, from the firm's matters, oldest first. A client with matters goes on
 * in the numbering most of them are in, after whatever other clients have taken there. One with none takes the firm's
 * next, if new clients do as a rule. Null when there's nothing to go by. A firm with no matters starts as the database
 * numbers one it's given no number for: "2026-0001".
 */
export function suggestMatterNumber(clientId: string, matters: NumberedMatter[], year: number): SuggestedNumber | null {
  if (!matters.length) return { number: `${year}-0001`, follows: "firm" };
  // Of the ways to read the firm's numbers, the one in which they go on best. On a tie, the first: "0015-26" goes on from
  // "0014-26", though it also follows "0015-25".
  let read: Reading[] = [];
  let best = -1;
  for (const oneCount of [false, true]) {
    for (const yearLast of [true, false]) {
      const way = readings(matters, year, { yearLast, oneCount });
      const going = goingOn(way);
      if (going <= best) continue;
      best = going;
      read = way.filter((r) => r !== null);
    }
  }

  const theirs = matters.some((m) => m.client === clientId);
  const base = theirs ? usual(read.filter((r) => r.client === clientId)) : newcomersJoin(read) ? usual(read.slice(-LATELY)) : undefined;
  if (!base) return null;
  const alike = read.filter((r) => r.series === base.series);
  const follows = theirs && alike.every((r) => r.client === clientId) ? "client" : "firm";
  const width = alike.reduce((most, r) => Math.max(most, r.width), 0);
  /** The first that's free after the latest: one mistyped far ahead doesn't take the rest along, nor an old matter brought in later. */
  const after = (among: Reading[]) => {
    const taken = new Set(among.map((r) => r.count));
    let next = (among.at(-1)?.count ?? BigInt(0)) + BigInt(1);
    while (taken.has(next)) next += BigInt(1);
    return next;
  };
  if (base.year === null) return { number: base.write(after(alike).toString().padStart(width, "0"), null), follows };

  // The latest year that's come: one still to come is a slip.
  const latest = alike.reduce((most, r) => (r.year! <= year && r.year! > most ? r.year! : most), 0);
  const there = alike.filter((r) => r.year === latest);
  // A new year begins at 1 again, unless the last one went on from the year before it.
  const before = alike.reduce((most, r) => (r.year! < latest && r.year! > most ? r.year! : most), 0);
  const highest = alike.reduce((most, r) => (r.year === before && r.count > most ? r.count : most), BigInt(0));
  const wentOn = before > 0 && there.every((r) => r.count > highest && r.count !== BigInt(1));
  const next = latest < year && !wentOn ? BigInt(1) : after(there);
  return { number: base.write(next.toString().padStart(width, "0"), year), follows };
}
