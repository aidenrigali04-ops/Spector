"use client";

import { clsx } from "clsx";
import { useEffect, useState } from "react";

/** The article's parts, with the one being read marked. */
export function Contents({ sections }: { sections: { id: string; title: string }[] }) {
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const past = sections.filter((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight * 0.35);
      setAt(past.at(-1)?.id ?? null);
    };
    const onScroll = () => void (frame ||= requestAnimationFrame(read));
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [sections]);
  return (
    <nav aria-label="In this article">
      <ol className="border-l border-line-strong">
        {sections.map((s) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              aria-current={at === s.id ? "location" : undefined}
              className={clsx("-ml-px block border-l-2 py-1.5 pl-4 text-[14.5px] leading-[1.4] transition-colors", at === s.id ? "border-cta font-medium text-ink" : "border-transparent text-ink-2 hover:text-ink")}
            >
              {s.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
