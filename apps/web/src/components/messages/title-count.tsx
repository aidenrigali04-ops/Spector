"use client";

import { useEffect } from "react";
import { useWaiting, waitingText } from "./waiting";

const PREFIX = /^\(\d+\+?\) /;

/** Counts what waits for you in the title of the tab Messages is open in: "(3) #bellhaven · Spector". */
export function TitleCount() {
  const n = useWaiting();
  useEffect(() => {
    const bare = () => document.title.replace(PREFIX, "");
    const put = (to: string) => {
      if (document.title !== to) document.title = to;
    };
    if (!n) return;
    const count = () => put(`(${waitingText(n)}) ${bare()}`);
    count();
    // Each page writes its own title when it's opened.
    const titles = new MutationObserver(count);
    titles.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      titles.disconnect();
      put(bare());
    };
  }, [n]);
  return null;
}
