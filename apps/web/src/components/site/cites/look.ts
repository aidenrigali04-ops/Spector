import type { Book } from "./books";
import type { Opened, VolumeList } from "./judge";

/*
 * Asks our server what a volume prints. It asks by book and volume and nothing else: the page, the names and the brief
 * stay in the browser. A volume is asked for once, a few at a time, and one that didn't come is asked for again next time.
 */

const AT_ONCE = 4;
const volumes = new Map<string, Promise<Opened>>();
let asking = 0;
const line: (() => void)[] = [];

export function openVolume(book: Pick<Book, "slug">, volume: number): Promise<Opened> {
  const which = `${book.slug}/${volume}`;
  const known = volumes.get(which);
  if (known) return known;
  const answer = ask(which);
  volumes.set(which, answer);
  void answer.then((opened) => {
    if (opened === "down") volumes.delete(which);
  });
  return answer;
}

async function ask(which: string): Promise<Opened> {
  if (asking >= AT_ONCE) await new Promise<void>((next) => line.push(next));
  asking += 1;
  try {
    const res = await fetch(`/api/citations/${which}`);
    if (res.ok) return (await res.json()) as VolumeList;
    return res.status === 404 ? "missing" : "down";
  } catch {
    return "down";
  } finally {
    asking -= 1;
    line.shift()?.();
  }
}
