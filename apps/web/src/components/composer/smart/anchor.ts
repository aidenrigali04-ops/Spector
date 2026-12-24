import { useLayoutEffect, useMemo, useRef } from "react";

/** Where a list or a card opens in the box: a word, a chip, or the @ just typed. */
export interface AnchorProps {
  /** The place in the sentence. */
  place: number;
  /** Where that is on the screen; null while it can't be said. */
  rectAt: (place: number) => DOMRect | null;
  /** The box, so what's open follows it as the page scrolls. */
  box: () => Element | null;
}

/** The place as Radix takes one: another place is another anchor, and it's measured again whenever the page moves it. */
export function useAnchor({ place, rectAt, box }: AnchorProps) {
  const latest = useRef({ rectAt, box });
  useLayoutEffect(() => {
    latest.current = { rectAt, box };
  });
  return useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => latest.current.rectAt(place) ?? latest.current.box()?.getBoundingClientRect() ?? new DOMRect(),
        get contextElement() {
          return latest.current.box() ?? undefined;
        },
      },
    }),
    [place],
  );
}
