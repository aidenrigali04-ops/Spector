"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { siteButton } from "../buttons";
import { Shell } from "../heading";
import { Clouds } from "../sky";
import { openLabel, tileFor, TILES, type Tile } from "./map";
import { FIRST, pickState, usePickedState } from "./picked";
import "./check.css";

/*
 * The hero of /check-a-lawyer: the country laid out above the clouds, one block for each state's record, and one line
 * to fill in. Picking a block lifts it and puts it at the start of the line; the list behind that block does the same
 * without the map.
 */
export function LookupHero() {
  const tile = tileFor(usePickedState());
  return (
    <section aria-labelledby="page-title" className="check-hero">
      <Clouds name="pricing" className="check-sky" />
      <Shell className="check-grid">
        <div className="check-words text-white">
          <h1 id="page-title" className="text-[42px] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[56px] lg:text-[64px] xl:text-[72px]">
            Is your lawyer <em className="font-serif font-normal tracking-[-0.03em]">really</em> a lawyer?
          </h1>
          <p className="mt-5 max-w-[33rem] text-[17px] leading-[1.55] text-balance text-white/95 md:text-[19px]">
            Every state keeps a public record of who may practice law there. Look your lawyer up before you pay them.
          </p>
          <LookUp tile={tile} />
        </div>
        <UsMap picked={tile.code} />
      </Shell>
    </section>
  );
}

/*
 * The state, the lawyer's name, and a button that opens the state's own record in a new tab. The states' sites don't
 * take a name in their address, so the name is copied on the way out for the visitor to paste. It's sent nowhere.
 */
function LookUp({ tile }: { tile: Tile }) {
  const [went, setWent] = useState<{ to: string; copied: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLAnchorElement>(null);
  const back = went?.to === tile.code ? went : null;

  return (
    <>
      <form
        role="search"
        aria-label="Look a lawyer up in their state’s record"
        className="check-bar"
        onSubmit={(e) => {
          e.preventDefault();
          button.current?.click();
        }}
      >
        <label className="check-state">
          <span className="sr-only">State</span>
          <span key={tile.code} aria-hidden="true" data-court={tile.court ? "" : undefined} className="check-code">
            {tile.code}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 text-muted" />
          <select value={tile.code} onChange={(e) => pickState(e.target.value)}>
            {TILES.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <input
          ref={field}
          onChange={() => setWent(null)}
          aria-label="Lawyer’s name"
          placeholder="Lawyer’s name"
          maxLength={100}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="search"
          className="check-name"
        />
        <a
          ref={button}
          href={tile.href}
          target="_blank"
          rel="noreferrer"
          onClick={() => setWent({ to: tile.code, copied: copyFrom(field.current) })}
          className={siteButton("primary", "h-12! max-sm:w-full")}
        >
          {openLabel(tile)}
          <span className="sr-only"> in {tile.name}, in a new tab</span>
        </a>
      </form>
      <p aria-live="polite" className="mt-3.5 min-h-[3.1em] text-[15px] text-pretty leading-[1.55] text-white">
        {back?.copied ? "We copied the name. " : null}
        {tile.note ??
          (back ? (
            <>{back.copied ? "Paste it" : "Type the name"} there, then look for &ldquo;Active&rdquo;.</>
          ) : (
            <>Opens the {tile.name} record. We copy the name, so you can paste it in.</>
          ))}
      </p>
    </>
  );
}

/** Copies what's in the field at once. The newer clipboard call finishes later, when the new tab has the focus and it's refused. */
function copyFrom(field: HTMLInputElement | null): boolean {
  if (!field?.value.trim()) return false;
  const before = document.activeElement;
  field.focus({ preventScroll: true });
  field.select();
  const copied = document.execCommand("copy");
  if (before instanceof HTMLElement && before !== document.body) before.focus({ preventScroll: true });
  else field.blur();
  return copied;
}

function UsMap({ picked }: { picked: string }) {
  const map = useRef<HTMLDivElement>(null);
  // On a slow phone a tap can land before the page is live. The block it lifted stays up, so the line takes its state.
  useEffect(() => {
    const early = map.current?.querySelector<HTMLInputElement>("input:checked");
    if (early && early.value !== FIRST) pickState(early.value);
  }, []);
  return (
    <div className="us-room">
      <div ref={map} role="radiogroup" aria-label="Pick a state on the map" className="us">
        {TILES.map((t) => (
          <label key={t.code} className="us-tile" data-court={t.court ? "" : undefined} style={{ gridColumn: t.col, gridRow: t.row, "--wave": t.col } as CSSProperties} data-edge={t.col < 3 ? "start" : t.col > 9 ? "end" : undefined}>
            <input type="radio" name="state-on-map" value={t.code} checked={t.code === picked} onChange={() => pickState(t.code)} className="sr-only" />
            <span className="us-block">
              <span className="us-top">{t.code}</span>
              <span className="us-name">{t.name}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="us-key">
        <span>
          <i /> Kept by the state bar
        </span>
        <span data-court="">
          <i /> Kept by the courts
        </span>
      </p>
    </div>
  );
}
