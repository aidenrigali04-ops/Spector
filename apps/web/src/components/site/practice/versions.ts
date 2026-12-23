/*
 * What changed between the version you sent and the one that came back, word by word. How the lines wrap, which way the
 * quotation marks curl and how long a dash is don't count: a contract picks those up on its way through a PDF. What's
 * left is sorted by what it could cost, from a short list of the words that carry a contract: not, will, may, and, or,
 * numbers, money, time, places.
 */

interface Token {
  text: string;
  /** What's compared: the word without its typography. */
  key: string;
  from: number;
  to: number;
}

export interface Change {
  id: number;
  /** Where it was in the version you sent. An addition has no length here: it's the place it went in. */
  out: readonly [number, number];
  /** Where it is in the version that came back. */
  in: readonly [number, number];
  was: string;
  now: string;
  /** What it means, in a sentence. */
  note: string;
  /** How much it could cost. */
  weight: number;
}

const TOKEN = /[$€£]?\p{N}[\p{N},]*(?:\.\p{N}+)?%?|[\p{L}\p{M}\p{N}]+(?:[’'‑-][\p{L}\p{M}\p{N}]+)*|[^\s\p{L}\p{M}\p{N}]/gu;

const plain = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[‘’‛ʼ`´]/g, "'")
    .replace(/[“”„«»]/g, '"')
    .replace(/[‐‑‒–—―]/g, "-");

function read(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((m) => ({ text: m[0], key: plain(m[0]), from: m.index, to: m.index + m[0].length }));
}

/** Past this many pairs, a stretch is first split where both sides share four words in a row found nowhere else. */
const MOST = 1_500_000;

/** Which token of `a` stayed as which token of `b`, in order. */
function align(a: readonly string[], b: readonly string[]): [number, number][] {
  const out: [number, number][] = [];
  const walk = (a0: number, a1: number, b0: number, b1: number) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++]);
    const tail: [number, number][] = [];
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.push([--a1, --b1]);
    const n = a1 - a0;
    const m = b1 - b0;
    if (n && m) {
      if (n * m > MOST) {
        let i = a0;
        let j = b0;
        const shared = anchors(a, b, a0, a1, b0, b1);
        if (shared.length)
          for (const [x, y] of [...shared, [a1, b1] as [number, number]]) {
            walk(i, x, j, y);
            if (x < a1) out.push([x, y]);
            i = x + 1;
            j = y + 1;
          }
      } else {
        const w = m + 1;
        const best = new Uint32Array((n + 1) * w);
        for (let i = n - 1; i >= 0; i--)
          for (let j = m - 1; j >= 0; j--)
            best[i * w + j] = a[a0 + i] === b[b0 + j] ? best[(i + 1) * w + j + 1]! + 1 : Math.max(best[(i + 1) * w + j]!, best[i * w + j + 1]!);
        let i = 0;
        let j = 0;
        while (i < n && j < m) {
          if (a[a0 + i] === b[b0 + j]) out.push([a0 + i++, b0 + j++]);
          else if (best[(i + 1) * w + j]! >= best[i * w + j + 1]!) i++;
          else j++;
        }
      }
    }
    out.push(...tail.reverse());
  };
  walk(0, a.length, 0, b.length);
  return out;
}

/** The first word of each run of four that's in both stretches once, kept where they come in the same order. */
function anchors(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number): [number, number][] {
  const once = (of: readonly string[], from: number, to: number) => {
    const at = new Map<string, number>();
    for (let i = from; i + 4 <= to; i++) {
      const run = of.slice(i, i + 4).join(" ");
      at.set(run, at.has(run) ? -1 : i);
    }
    return at;
  };
  const inB = once(b, b0, b1);
  const pairs: [number, number][] = [];
  for (const [run, i] of once(a, a0, a1)) {
    const j = inB.get(run);
    if (i >= 0 && j !== undefined && j >= 0) pairs.push([i, j]);
  }
  pairs.sort((x, y) => x[0] - y[0]);
  // The longest run of pairs that goes forward on both sides.
  const ends: number[] = [];
  const back = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[ends[mid]!]![1] < j) lo = mid + 1;
      else hi = mid;
    }
    if (lo) back[k] = ends[lo - 1]!;
    ends[lo] = k;
  });
  const kept: [number, number][] = [];
  for (let k = ends.at(-1) ?? -1; k >= 0; k = back[k]!) kept.push(pairs[k]!);
  return kept.reverse();
}

const isWord = (t: Token) => /[\p{L}\p{N}]/u.test(t.key);

interface Run {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** The stretches that differ. Two rewrites with only a "the" or a comma left between them read as one. */
function stretches(a: readonly Token[], b: readonly Token[], pairs: readonly [number, number][]): Run[] {
  const runs: Run[] = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (x > i || y > j) runs.push({ a0: i, a1: x, b0: j, b1: y });
    i = x + 1;
    j = y + 1;
  }
  const words = (r: Run) => a.slice(r.a0, r.a1).filter(isWord).length + b.slice(r.b0, r.b1).filter(isWord).length;
  const joined: Run[] = [];
  for (const r of runs) {
    const last = joined.at(-1);
    const left = last ? a.slice(last.a1, r.a0) : [];
    const small = left.length > 0 && left.length <= 2 && left.reduce((n, t) => n + t.text.length, 0) <= 8 && !left.some((t) => /\p{N}|[.;:]/u.test(t.key));
    if (last && small && Math.min(words(last), words(r)) >= 3) {
      last.a1 = r.a1;
      last.b1 = r.b1;
    } else joined.push({ ...r });
  }
  return joined.map((r) => settle(a, b, r));
}

/** Words that only came out or only went in can often be cut in several places. This one starts where a sentence does. */
function settle(a: readonly Token[], b: readonly Token[], r: Run): Run {
  const only = r.b0 === r.b1 ? a : r.a0 === r.a1 ? b : null;
  if (!only) return r;
  const from = only === a ? r.a0 : r.b0;
  const to = only === a ? r.a1 : r.b1;
  const starts = (at: number) => (at === 0 || /[.;:!?]/.test(only[at - 1]!.key) ? 2 : 0) + (/^\p{Lu}/u.test(only[at]?.text ?? "") ? 1 : 0);
  let shift = 0;
  for (let k = 1; from - k >= 0 && only[from - k]!.key === only[to - k]!.key; k++) if (starts(from - k) > starts(from + shift)) shift = -k;
  for (let k = 1; to + k <= only.length && only[from + k - 1]!.key === only[to + k - 1]!.key; k++) if (starts(from + k) > starts(from + shift)) shift = k;
  return { a0: r.a0 + shift, a1: r.a1 + shift, b0: r.b0 + shift, b1: r.b1 + shift };
}

const NO = new Set(["not", "no", "never", "neither", "nor", "none", "cannot", "without", "unless", "except", "nothing", "nobody"]);
const MUST = new Set(["will", "shall", "must", "agrees", "undertakes"]);
const CAN = new Set(["may", "can", "could", "should", "might"]);
const COUNT = new Set("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen eighteen twenty thirty forty forty-five sixty ninety hundred thousand million half third quarter".split(" "));
const TIME = /^(?:(?:business|calendar)? ?)?(?:hour|day|week|month|quarter|year)s?$|ly$/;
const LEVEL = new Set(
  "reasonable reasonably material materially sole solely absolute best commercially knowledge knowingly known foreseeable gross grossly willful substantial substantially prompt promptly immediately exclusive exclusively irrevocable irrevocably perpetual worldwide written mutual direct indirect consequential unlimited".split(" "),
);
const WHERE = /\b(?:laws?|courts?|venue|jurisdiction|state of|county|brought in|arbitrat\w+|governed)\b/i;

const lower = (t: readonly Token[]) => t.filter(isWord).map((w) => w.key.toLowerCase());
const gained = (from: readonly string[], to: readonly string[], set: ReadonlySet<string>) => to.find((w) => set.has(w) && !from.includes(w));

/** One letter's difference, or an ending's: what's kept on each side of it, and what came out or went in. */
export function letters(was: string, now: string): { head: string; out: string; in: string; tail: string } | null {
  if (!/^\p{L}+$/u.test(was) || !/^\p{L}+$/u.test(now) || was.toLowerCase() === now.toLowerCase()) return null;
  const [long, short] = was.length > now.length ? [was, now] : [now, was];
  const more = long.length - short.length;
  if (more < 1 || more > 2 || short.length < 3) return null;
  let head = 0;
  while (head < short.length && long[head]!.toLowerCase() === short[head]!.toLowerCase()) head++;
  if (long.slice(head + more).toLowerCase() !== short.slice(head).toLowerCase()) return null;
  const part = long.slice(head, head + more);
  return { head: long.slice(0, head), out: long === was ? part : "", in: long === now ? part : "", tail: long.slice(head + more) };
}

const quoted = (w: string) => `“${w}”`;

function weigh(a: readonly Token[], b: readonly Token[], r: Run): { note: string; weight: number } {
  const out = a.slice(r.a0, r.a1);
  const come = b.slice(r.b0, r.b1);
  const was = lower(out);
  const now = lower(come);
  if (!was.length && !now.length) return { note: "Only the punctuation changed.", weight: 30 };
  if (was.join(" ") === now.join(" ")) return { note: out.map((t) => t.key).join("") === come.map((t) => t.key).join("") ? "Only the punctuation changed." : "Only the capital letters changed, or the punctuation.", weight: 32 };

  const whole = Math.max(was.length, now.length) >= 9 && (!was.length || !now.length);
  const some = was.length ? (now.length ? "changed" : "came out") : "went in";
  if (was.join() === "neither" && now.join() === "either") return { note: "An N is gone. What neither side could do, either side can.", weight: 100 };
  if (was.join() === "either" && now.join() === "neither") return { note: "An N went in. What either side could do, neither side can.", weight: 100 };
  const lost = gained(now, was, NO);
  const got = gained(was, now, NO);
  if (!whole && lost && !got) return { note: `A ${quoted(lost)} came out.`, weight: 98 };
  if (!whole && got && !lost) return { note: `A ${quoted(got)} went in.`, weight: 98 };
  if (whole) return { note: `A whole ${Math.max(was.length, now.length) > 60 ? "paragraph" : "sentence"} ${some}.`, weight: 86 };

  const money = (t: readonly Token[]) => t.filter((w) => /^[$€£]/.test(w.key)).map((w) => w.key);
  if (money(out).join() !== money(come).join()) return { note: `An amount of money ${some}.`, weight: 96 };
  if (gained(now, was, MUST) && gained(was, now, CAN)) return { note: "A promise became a choice.", weight: 94 };
  if (gained(now, was, CAN) && gained(was, now, MUST)) return { note: "A choice became a promise.", weight: 94 };

  const numbers = (w: readonly string[]) => w.filter((x) => /\p{N}/u.test(x) || COUNT.has(x));
  if (numbers(was).join() !== numbers(now).join()) {
    const near = [...was, ...now, ...lower(a.slice(r.a1, r.a1 + 3))];
    if (near.some((w) => /^(?:percent|per cent)$|%$/.test(w))) return { note: `A percentage ${some}.`, weight: 92 };
    return { note: near.some((w) => TIME.test(w) && !LEVEL.has(w)) ? `A length of time ${some}.` : `A number ${some}.`, weight: 92 };
  }
  if ((was.includes("and") && now.includes("or")) || (was.includes("or") && now.includes("and"))) return { note: was.includes("and") ? "“And” became “or”." : "“Or” became “and”.", weight: 84 };

  const around = [...a.slice(Math.max(0, r.a0 - 8), r.a0), ...a.slice(r.a1, r.a1 + 6)].map((t) => t.key).join(" ");
  if (WHERE.test(around) && [...out, ...come].some((t) => /^\p{Lu}/u.test(t.text)) && was.length < 6 && now.length < 6) return { note: "Which law or which court changed.", weight: 88 };
  const level = gained(now, was, LEVEL) ?? gained(was, now, LEVEL);
  if (level) return { note: `${quoted(level)} ${was.includes(level) ? "came out" : "went in"}.`, weight: 80 };
  if (was.length === 1 && now.length === 1 && letters(out.find(isWord)!.text, come.find(isWord)!.text)) return { note: "One word lost or gained a letter or two.", weight: 50 };
  if (!now.length) return { note: was.length === 1 ? "One word came out." : `${was.length} words came out.`, weight: 62 };
  if (!was.length) return { note: now.length === 1 ? "One word went in." : `${now.length} words went in.`, weight: 62 };
  return { note: "It’s worded another way.", weight: 58 };
}

/** Every change from one version to the other, in reading order. */
export function changes(sent: string, back: string): Change[] {
  const a = read(sent);
  const b = read(back);
  const pairs = align(
    a.map((t) => t.key),
    b.map((t) => t.key),
  );
  const span = (of: readonly Token[], from: number, to: number): readonly [number, number] => {
    if (to > from) return [of[from]!.from, of[to - 1]!.to];
    const at = of[from - 1]?.to ?? of[from]?.from ?? 0;
    return [at, at];
  };
  const list = stretches(a, b, pairs).map((r, id) => {
    const out = span(a, r.a0, r.a1);
    const came = span(b, r.b0, r.b1);
    return { id, out, in: came, was: sent.slice(...out), now: back.slice(...came), ...weigh(a, b, r) };
  });
  // The same words out of one place and into another weren't lost.
  const words = (text: string) => lower(read(text)).join(" ");
  const went = new Map(list.filter((c) => !c.now && c.was.length > 40).map((c) => [words(c.was), c]));
  for (const c of list) {
    const from = c.was ? undefined : went.get(words(c.now));
    if (from) for (const half of [from, c]) Object.assign(half, { note: half === c ? "It moved here from another place, word for word." : "It moved to another place, word for word.", weight: 44 });
  }
  return list;
}

/** The same changes, the costly ones first. */
export const byCost = (list: readonly Change[]): Change[] => [...list].sort((x, y) => y.weight - x.weight || x.id - y.id);

/** The words before and after a change, as far as `size` letters each way. */
export function around(back: string, c: Change, size = 90): { before: string; after: string; opens: boolean; ends: boolean } {
  const flat = (s: string) => s.replace(/\s+/g, " ");
  const head = flat(back.slice(Math.max(0, c.in[0] - size * 2), c.in[0]));
  const tail = flat(back.slice(c.in[1], c.in[1] + size * 2));
  const cutHead = head.length > size;
  const cutTail = tail.length > size;
  return {
    before: cutHead ? head.slice(-size).replace(/^\S*\s/, "") : head.trimStart(),
    after: cutTail ? tail.slice(0, size).replace(/\s\S*$/, "") : tail.trimEnd(),
    opens: !cutHead && c.in[0] <= size * 2,
    ends: !cutTail && c.in[1] + size * 2 >= back.length,
  };
}

/** The other side of the deal in the sample: Quayside Sensors, from the sample firm's matter. */
export const SENT = `4. Confidentiality. Each party will keep the other’s information confidential for three years after this agreement ends. Neither party may share it with a contractor without the other’s written consent. A party that learns of a leak will tell the other within five days.

5. Disputes. Maine law governs this agreement. Any claim will be brought in Portland, and the losing party will pay the other’s reasonable legal fees.`;

export const BACK = `4. Confidentiality. Each party will keep the other’s information confidential for one year after this agreement ends. Either party may share it with a contractor without the other’s written consent. A party that learns of a leak may tell the other within five days.

5. Disputes. Maine law governs this agreement. Any claim will be brought in Portland, and the losing party will pay the other’s legal fees.`;

/** The one change their note owned up to. */
export const THEY_SAID = { words: "Fine with us. We only shortened the term.", about: "one year" };
