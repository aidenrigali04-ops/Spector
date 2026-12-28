"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

/*
 * How a list of Messages was left, for Back: its tab, its filter, how far down it was. The router keeps the last pages
 * whole only until something refreshes, as reading a conversation does. This stays until the tab is closed, under the
 * step of the browser's history that the page is. Come to afresh, a page is another step, and starts over.
 */
const left = new Map<string, unknown>();

/** Where something on this page is kept. A browser that doesn't name its steps has it for as long as the router keeps the page. */
function useAt(name: string): () => string {
  const { bfcacheId } = useRouter();
  return useCallback(() => {
    const { navigation } = globalThis as { navigation?: { currentEntry?: { key: string } | null } };
    return `${navigation?.currentEntry?.key ?? bfcacheId} ${name}`;
  }, [bfcacheId, name]);
}

/** State that Back finds as it was left. `name` is the screen's own: a page may be drawn before its step is there. */
export function useLeft<T>(name: string, first: T) {
  const at = useAt(name);
  const state = useState<T>(() => (left.has(at()) ? (left.get(at()) as T) : first));
  const [value] = state;
  useEffect(() => void left.set(at(), value), [at, value]);
  return state;
}

/**
 * What a list is searched for: the words, and a ref for their field. Words typed before the page was ready count too.
 * React isn't told of those, so the list would stay whole under them.
 */
export function useLeftWords(name: string) {
  const [words, setWords] = useLeft(name, "");
  const field = useRef<HTMLInputElement>(null);
  const takeOver = useEffectEvent(() => {
    if (field.current && field.current.value !== words) setWords(field.current.value);
  });
  useLayoutEffect(() => takeOver(), []);
  return { words, setWords, field };
}

/** For a list that scrolls in its own box, to spread on it: Back finds it as far down as it was. */
export function useLeftAt<E extends HTMLElement>() {
  const at = useAt("scroll");
  const ref = useRef<E>(null);
  useLayoutEffect(() => {
    const top = left.get(at());
    if (ref.current && typeof top === "number") ref.current.scrollTop = top;
  }, [at]);
  return { ref, onScroll: () => void left.set(at(), ref.current?.scrollTop ?? 0) };
}
