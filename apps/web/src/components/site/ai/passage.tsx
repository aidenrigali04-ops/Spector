import { clsx } from "clsx";

/** Which words were pressed last, and how many times, so pressing the same source again plays its mark again. */
export interface Pressed {
  words: string | null;
  n: number;
}

/** A passage with the words an answer quotes marked where they stand; the ones just pressed light up. */
export function Passage({ text, words, pressed = null, className }: { text: string; words: readonly string[]; pressed?: Pressed | null; className?: string }) {
  const parts: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const w of words) {
    const from = text.indexOf(w, at);
    if (from < 0) continue;
    if (from > at) parts.push({ text: text.slice(at, from), marked: false });
    parts.push({ text: w, marked: true });
    at = from + w.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), marked: false });
  return (
    <p className={clsx("font-serif text-[16px] leading-[1.5] text-ink-2", className)}>
      {parts.map(({ text: t, marked }, i) =>
        marked ? (
          <mark key={`${i}-${pressed?.words === t ? pressed.n : 0}`} className={clsx("took-words", pressed?.words === t && "took-words-now")}>
            {t}
          </mark>
        ) : (
          t
        ),
      )}
    </p>
  );
}
