"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { Fragment, useState, type KeyboardEvent } from "react";
import { useLibrary } from "./library-state";
import { FirstPage } from "./paper";

export interface BookShelf {
  slug: string;
  name: string;
  lead: string;
  groups: { name: string; items: { slug: string; name: string; pages: number }[] }[];
}

/**
 * The library as lawyers have always kept it: a form book. Tabs down the edge for each kind of document, a contents
 * page, and facing it the first page of whichever one is pointed at. On a phone each tab opens its list under it.
 */
export function Book({ shelves, start }: { shelves: BookShelf[]; /** The shelf it lies open at. */ start: string }) {
  const { typed, type, found, pages, bring, entries } = useLibrary();
  const [open, setOpen] = useState<string | null>(start);
  const [turns, setTurns] = useState({ n: 0, back: false });
  const [pointed, point] = useState<string | null>(null);
  const searching = typed.trim() !== "" && found.length > 0;
  const shelf = shelves.find((s) => s.slug === open);
  const shown = pointed ?? (searching ? found[0]!.slug : shelf?.groups[0]?.items[0]?.slug) ?? null;
  const entry = entries.find((e) => e.slug === shown);
  const page = shown ? pages[shown] : undefined;
  const pagesOf = (slug: string) => shelves.flatMap((s) => s.groups).flatMap((g) => g.items).find((i) => i.slug === slug)?.pages ?? 1;

  const turnTo = (slug: string) => {
    const from = shelves.findIndex((s) => s.slug === open);
    const to = shelves.findIndex((s) => s.slug === slug);
    bring([slug]);
    type("");
    point(null);
    // Pressing the open one shuts it on a phone, where the lists stand under their tabs. The book always lies open.
    if (slug === open && !searching) {
      if (window.matchMedia("(max-width: 1023px)").matches) setOpen(null);
      return;
    }
    setOpen(slug);
    setTurns((t) => ({ n: t.n + 1, back: to < from }));
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...(e.currentTarget.closest(".book")?.querySelectorAll<HTMLButtonElement>(".book-tab button") ?? [])];
    all[(all.indexOf(e.currentTarget) + step + all.length) % all.length]?.focus();
  };

  const list = (items: { slug: string; name: string; pages: number }[], near: string) => (
    <ul>
      {items.map((t) => (
        <li key={t.slug}>
          <Link
            href={`/legal-templates/${t.slug}`}
            data-shown={t.slug === shown || undefined}
            onPointerEnter={(e) => {
              if (e.pointerType !== "mouse") return;
              bring([near]);
              point(t.slug);
            }}
            onFocus={() => {
              bring([near]);
              point(t.slug);
            }}
          >
            <span>{t.name}</span>
            <span aria-hidden="true" className="book-dots" />
            <span className="book-count">
              {t.pages} {t.pages === 1 ? "page" : "pages"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="book" id="book">
      <div className="book-left" aria-hidden="true">
        {entry ? (
          <Link key={entry.slug} href={`/legal-templates/${entry.slug}`} tabIndex={-1}>
            <span className="lib-name">{entry.name}</span>
            {page ? <FirstPage {...page} /> : null}
            <span className="book-use">
              <span>{entry.use}</span>
              <b>Open it</b>
            </span>
          </Link>
        ) : null}
      </div>
      {searching ? (
        <div className="book-page book-found">
          <h3>Found for “{typed.trim()}”</h3>
          <div>{list(found.slice(0, 24).map((e) => ({ slug: e.slug, name: e.name, pages: pagesOf(e.slug) })), found[0]!.shelf)}</div>
        </div>
      ) : null}
      {shelves.map((s) => {
        const on = !searching && s.slug === open;
        return (
          <Fragment key={s.slug}>
            <h3 className={clsx("book-tab", on && "book-tab-on")}>
              <button type="button" aria-expanded={on} aria-controls={`shelf-${s.slug}`} onClick={() => turnTo(s.slug)} onKeyDown={onKey} onPointerEnter={() => bring([s.slug])}>
                {s.name}
              </button>
            </h3>
            <div id={`shelf-${s.slug}`} className="book-page" hidden={!on}>
              <p className="book-title">
                <Link href={`/legal-templates/${s.slug}`}>{s.name}</Link>
              </p>
              <p className="book-lead">{s.lead}</p>
              <div>
                {s.groups.map((g) => (
                  <section key={g.name} aria-label={g.name}>
                    <h4>{g.name}</h4>
                    {list(g.items, s.slug)}
                  </section>
                ))}
              </div>
            </div>
          </Fragment>
        );
      })}
      {turns.n ? <span key={turns.n} aria-hidden="true" className={clsx("book-leaf", turns.back && "book-leaf-back")} /> : null}
    </div>
  );
}
