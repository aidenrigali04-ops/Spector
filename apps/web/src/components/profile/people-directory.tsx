"use client";

import { placeLine, practiceLabel } from "@spector/core";
import { MapPin, Search, X } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Button, Input } from "@/components/ui";
import type { Colleague } from "@/server/member-profiles";
import { PersonAvatar } from "./profile-card";

const SHOWN_AREAS = 3;

/** The words a colleague can be found by: name, title, role, headline, practice areas and place. */
export function colleagueWords(c: Colleague): string {
  return [c.name, c.title, c.roleLabel, c.headline, ...c.practiceAreas.map(practiceLabel), c.city, c.state].filter(Boolean).join(" ").toLowerCase();
}

/** Colleagues matching every word typed, in the order given. */
export function findColleagues(people: Colleague[], query: string): Colleague[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return people;
  return people.filter((c) => {
    const text = colleagueWords(c);
    return words.every((w) => text.includes(w));
  });
}

/*
 * Settings → Team, People (S3): everyone at the firm as a tile with what they practice. Typing narrows the tiles by
 * name, practice area, title or place. A tile opens the colleague's whole profile; your own empty tile opens the
 * editor instead.
 */
export function PeopleDirectory({ people }: { people: Colleague[] }) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const shown = findColleagues(people, deferred);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-[320px]">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
          <Input
            type="search"
            aria-label="Find a colleague"
            placeholder="Find by name or practice area"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-8"
          />
        </div>
        <p className="text-sm text-muted" aria-live="polite">
          {deferred ? `${shown.length} of ${people.length}` : `${people.length} ${people.length === 1 ? "person" : "people"}`}
        </p>
      </div>
      {shown.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <li key={c.userId} className="min-w-0">
              <PersonTile person={c} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-strong px-5 py-8">
          <p className="text-sm text-ink">No one at the firm matches &ldquo;{deferred}&rdquo;.</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => setQuery("")}>
            <X aria-hidden />
            Clear search
          </Button>
        </div>
      )}
    </div>
  );
}

function PersonTile({ person: c }: { person: Colleague }) {
  const empty = !c.headline && c.practiceAreas.length === 0;
  const place = placeLine(c.city, c.state);
  const more = c.practiceAreas.length - SHOWN_AREAS;
  const href = c.you && empty ? "/settings/profile" : `/settings/members/${c.userId}`;
  return (
    <Link
      href={href}
      className="group flex h-full flex-col gap-3 rounded-xl border border-line bg-card p-4 transition-[border-color,box-shadow] duration-[var(--dur-fast)] hover:border-line-strong hover:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
    >
      <span className="flex items-start gap-3">
        <PersonAvatar name={c.name} photo={c.photo} size={40} />
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-ink group-hover:underline">{c.name || "Unnamed"}</span>
            {c.you ? <span className="shrink-0 rounded-sm bg-surface px-1.5 text-xs text-muted">You</span> : null}
          </span>
          <span className="truncate text-xs text-muted">{[c.title, c.roleLabel].filter(Boolean).join(" · ")}</span>
        </span>
      </span>
      {c.headline ? <span className="line-clamp-2 font-serif text-[15px] leading-snug text-ink">{c.headline}</span> : null}
      {c.practiceAreas.length > 0 ? (
        <span className="flex flex-wrap gap-1.5">
          {c.practiceAreas.slice(0, SHOWN_AREAS).map((a) => (
            <span key={a} className="rounded-full border border-line bg-surface px-2 py-0.5 text-xs text-ink">
              {practiceLabel(a)}
            </span>
          ))}
          {more > 0 ? <span className="px-1 py-0.5 text-xs text-muted">+{more} more</span> : null}
        </span>
      ) : null}
      {empty ? <span className="text-xs text-muted">{c.you ? "Add your headline and practice areas" : "No profile yet"}</span> : null}
      {place ? (
        <span className="mt-auto flex items-center gap-1 text-xs text-muted">
          <MapPin aria-hidden className="size-3.5 text-icon" />
          {place}
        </span>
      ) : null}
    </Link>
  );
}
