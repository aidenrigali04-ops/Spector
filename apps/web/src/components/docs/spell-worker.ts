/// <reference lib="webworker" />
import { spellWorker, type SpellRequest } from "./spell-service";

/*
 * The spelling worker (M4 Task 18): checks words off the page's main thread, so typing never waits on
 * the dictionary. Its two files are served from /spelling (a copy of dictionary-en's, which a test keeps
 * the same), fetched when the page first asks, once a tab.
 */

const scope = self as unknown as DedicatedWorkerGlobalScope;

async function load(url: string) {
  const [aff, dic] = await Promise.all(
    [".aff", ".dic"].map(async (ext) => {
      const response = await fetch(url + ext);
      if (!response.ok) throw new Error(`The dictionary's ${ext} file answered ${response.status}`);
      return response.text();
    }),
  );
  return { aff: aff!, dic: dic! };
}

const answer = spellWorker((reply) => scope.postMessage(reply), load);
scope.onmessage = (event: MessageEvent<SpellRequest>) => void answer(event.data);
