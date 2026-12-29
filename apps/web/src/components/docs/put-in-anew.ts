import type { Transaction } from "@tiptap/pm/state";

/** Whether the whole text was put in anew: someone's newer save, an older version brought back. */
export function putInAnew({ docs, mapping }: Transaction): boolean {
  let whole = false;
  mapping.maps.forEach((map, i) => map.forEach((from, to) => void (whole ||= from === 0 && to === docs[i]!.content.size)));
  return whole;
}
