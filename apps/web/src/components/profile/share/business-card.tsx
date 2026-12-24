"use client";

import { brandFontStack, brandShades, DEFAULT_BRAND_COLOR } from "@spector/core";
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Button, Callout, Card, CardBody, CardDescription, CardHeader, CardTitle, Field, Input, Segmented, Switch } from "@/components/ui";
import { BRAND_FONT_VARIABLES } from "@/lib/brand-fonts";
import type { OwnShare } from "@/server/share";
import { CARD, drawBack, drawFront, trimmed, type CardField, type CardLook, type CardText, type Logo, type Spot } from "./card";
import type { Picture, PicturePage } from "./picture-pdf";
import type { Kept } from "./share-view";

const FIELDS: { field: CardField; label: string; most: number }[] = [
  { field: "name", label: "Name", most: 60 },
  { field: "title", label: "Title", most: 60 },
  { field: "firm", label: "Firm", most: 60 },
  { field: "phone", label: "Phone", most: 40 },
  { field: "email", label: "Email", most: 80 },
  { field: "place", label: "Place", most: 90 },
];

type Draw = (ctx: CanvasRenderingContext2D, scale: number, bleed: boolean) => Spot[];

/** Saves a file the browser made. */
function save(bytes: Uint8Array<ArrayBuffer>, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One side of the card at 600 dots an inch, with its bleed. */
function picture(draw: Draw): Picture {
  const scale = 6;
  const canvas = document.createElement("canvas");
  canvas.width = (CARD.width + CARD.bleed * 2) * scale;
  canvas.height = (CARD.height + CARD.bleed * 2) * scale;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  draw(ctx, scale, true);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const rgb = new Uint8Array(width * height * 3);
  for (let from = 0, to = 0; from < data.length; from += 4, to += 3) rgb.set([data[from]!, data[from + 1]!, data[from + 2]!], to);
  return { width, height, rgb };
}

/** A business card made from the page, shown as it will print. */
export function BusinessCard({
  share,
  text,
  kept,
  onText,
  onKeep,
  onReset,
}: {
  share: OwnShare;
  text: CardText;
  kept: Kept;
  onText: (field: CardField, value: string) => void;
  onKeep: (next: Partial<Kept>) => void;
  onReset: () => void;
}) {
  const ids = useId();
  const id = (field: CardField) => `${ids}-${field}`;
  const [on, setOn] = useState<CardField | null>(null);
  const [state, setState] = useState<"shop" | "sheet" | "failed" | null>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const { family, loaded } = useFont(probe, brandFontStack(share.font), Object.values(text).join(" "));
  const logo = useLogo(kept.logo ? share.logo : null);

  const brand = brandShades(share.color ?? DEFAULT_BRAND_COLOR).base;
  const look: CardLook = { font: family ?? "sans-serif", back: { brand, black: "#101010", white: "#ffffff" }[kept.back], logo };
  const page = { code: `${share.url}?from=card`, address: share.url.replace(/^https?:\/\//, "") };
  const front: Draw = (ctx, scale, bleed) => drawFront(ctx, scale, bleed, text, look);
  const back: Draw = (ctx, scale, bleed) => drawBack(ctx, scale, bleed, text, look, page);
  const drawn = JSON.stringify([text, look.font, look.back, logo?.image.src, loaded]);
  const pick = (field: CardField) => document.getElementById(id(field))?.focus();

  const download = async (which: "shop" | "sheet") => {
    setState(which);
    try {
      const { picturePdf, sheetPages, shopPages } = await import("./picture-pdf");
      const pages: PicturePage[] = which === "shop" ? shopPages() : sheetPages();
      save(await picturePdf([picture(front), picture(back)], pages), `${share.slug}-business-card${which === "shop" ? "" : "s"}.pdf`);
      setState(null);
    } catch {
      setState("failed");
    }
  };

  const field = ({ field: name, label, most }: (typeof FIELDS)[number]) => (
    <Field key={name} label={label === "Firm" && share.student ? "School" : label}>
      {({ describedBy }) => (
        <Input
          id={id(name)}
          aria-label={label === "Firm" && share.student ? "School" : label}
          aria-describedby={describedBy}
          value={text[name]}
          maxLength={most}
          autoComplete="off"
          onChange={(e) => onText(name, e.target.value)}
          onFocus={() => setOn(name)}
          onBlur={() => setOn(null)}
        />
      )}
    </Field>
  );
  const changed = Object.keys(kept.text).length > 0 || kept.back !== "brand" || !kept.logo;
  return (
    <Card>
      <CardHeader className="relative">
        <CardTitle as="h2">Business card</CardTitle>
        {changed ? (
          <Button size="sm" variant="ghost" className="absolute! top-4 right-3" onClick={onReset}>
            Start over
          </Button>
        ) : null}
        <CardDescription>The code on the back opens your page. What you change here stays on your card and email signature.</CardDescription>
      </CardHeader>
      <CardBody className="flex flex-col gap-6">
        <div className={`${BRAND_FONT_VARIABLES} rounded-md bg-surface p-7`}>
          <span ref={probe} aria-hidden="true" style={{ fontFamily: brandFontStack(share.font) }} />
          <div className="mx-auto grid max-w-[420px] gap-x-12 gap-y-10 @2xl:max-w-[860px] @2xl:grid-cols-2">
            <Proof label="Front" alt={`Front of the card: ${[text.name, text.title, text.firm, text.phone, text.email, text.place].filter((s) => s.trim()).join(", ")}`} ready={family !== null} draw={front} drawn={drawn} on={on} onPick={pick} />
            <Proof label="Back" alt={`Back of the card: a code that opens ${page.address}, and the words: ${text.beside}`} ready={family !== null} draw={back} drawn={drawn} on={on} onPick={pick} />
          </div>
        </div>

        <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
          {FIELDS.map(field)}
          <div className="@md:col-span-2">{field({ field: "beside", label: "Beside the code", most: 90 })}</div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Color of the back</span>
            <Segmented
              fill
              aria-label="Color of the back"
              value={kept.back}
              onValueChange={(back) => onKeep({ back })}
              options={[
                { value: "brand", label: <Swatch color={brand}>{share.color ? "Firm’s" : "Blue"}</Swatch> },
                { value: "black", label: <Swatch color="#101010">Black</Swatch> },
                { value: "white", label: <Swatch color="#ffffff">White</Swatch> },
              ]}
            />
          </div>
        </div>
        {share.logo ? (
          <label className="-mt-1 flex w-fit cursor-pointer items-center gap-2.5 text-sm text-ink">
            <Switch checked={kept.logo} onCheckedChange={(on) => onKeep({ logo: on })} />
            Show the firm’s logo
          </label>
        ) : null}

        {share.temporary ? (
          <Callout title="Don’t print this yet">Spector’s web address will change before it opens to everyone, and a printed code can’t change with it.</Callout>
        ) : null}
        <div className="flex flex-col gap-3">
          <div className="grid items-center justify-items-start gap-x-4 gap-y-1.5 @xl:grid-cols-[max-content_minmax(0,1fr)] @xl:gap-y-3">
            <Button className="@xl:w-full" loading={state === "shop"} disabled={!family || state === "sheet"} onClick={() => download("shop")}>
              Download for a print shop
            </Button>
            <p className="text-muted">3.5 by 2 inches, with bleed and trim marked.</p>
            <Button className="mt-2 @xl:mt-0 @xl:w-full" loading={state === "sheet"} disabled={!family || state === "shop"} onClick={() => download("sheet")}>
              Download a sheet of ten
            </Button>
            <p className="text-muted">For your own printer and Avery 8371 cards. Print at actual size, on both sides, flipped on the long edge.</p>
          </div>
          <p role="status" className={state === "failed" ? "text-danger" : "sr-only"}>
            {state === "failed" ? "Your browser couldn’t make the file. Try again in a current version of Chrome, Edge, Safari or Firefox." : ""}
          </p>
        </div>
      </CardBody>
    </Card>
  );
}

function Swatch({ color, children }: { color: string; children: string }) {
  return (
    <>
      <span aria-hidden="true" className="size-3 rounded-xs shadow-[inset_0_0_0_1px_rgb(14_20_34/0.18)]" style={{ background: color }} />
      {children}
    </>
  );
}

/** One side as it will be cut, with the shop's crop marks round it. Pressing a line on it goes to its field. */
function Proof({ label, alt, ready, draw, drawn, on, onPick }: { label: string; alt: string; ready: boolean; draw: Draw; drawn: string; on: CardField | null; onPick: (field: CardField) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const spots = useRef<Spot[]>([]);
  const paint = useRef(() => {});
  useLayoutEffect(() => {
    paint.current = () => {
      const c = canvas.current;
      const width = c?.clientWidth ?? 0;
      if (!c || !ready || width === 0) return;
      const dots = Math.round(width * window.devicePixelRatio);
      c.width = dots;
      c.height = Math.round((dots * CARD.height) / CARD.width);
      const ctx = c.getContext("2d")!;
      spots.current = draw(ctx, dots / CARD.width, false);
      const spot = spots.current.find((s) => s.field === on);
      if (!spot) return;
      ctx.strokeStyle = "#2457f5";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(spot.x - 4, spot.y - 3, spot.width + 8, spot.height + 6, 2.5);
      ctx.stroke();
    };
    paint.current();
    // `drawn` says when what `draw` draws has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, on, ready]);
  useEffect(() => {
    const sized = new ResizeObserver(() => paint.current());
    sized.observe(canvas.current!);
    return () => sized.disconnect();
  }, []);

  const under = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const [x, y] = [((e.clientX - box.left) / box.width) * CARD.width, ((e.clientY - box.top) / box.height) * CARD.height];
    // Lines sit close together: the nearest one that's near enough.
    const away = (s: Spot) => Math.abs(y - (s.y + s.height / 2));
    return spots.current.filter((s) => x >= s.x - 4 && x <= s.x + s.width + 4 && away(s) <= s.height / 2 + 3).sort((a, b) => away(a) - away(b))[0];
  };
  return (
    <figure className="min-w-0">
      <div className="relative">
        {CROP.map((at) => (
          <span key={at} aria-hidden="true" className={`absolute bg-[#98a2b3] ${at}`} />
        ))}
        <canvas
          ref={canvas}
          role="img"
          aria-label={alt}
          className={`block aspect-[350/200] w-full bg-white shadow-[0_1px_2px_rgb(14_20_34/0.08),0_10px_28px_-14px_rgb(14_20_34/0.28)] transition-opacity duration-[var(--dur)] ${ready ? "" : "opacity-0"}`}
          onPointerMove={(e) => {
            e.currentTarget.style.cursor = under(e) ? "text" : "";
          }}
          onPointerDown={(e) => {
            const spot = under(e);
            if (!spot) return;
            e.preventDefault();
            onPick(spot.field);
          }}
        />
      </div>
      <figcaption className="mt-4 text-center text-xs text-muted">{label}</figcaption>
    </figure>
  );
}

/** Two short lines outside each corner. */
const CROP = [
  "top-0 -left-3.5 h-px w-2.5",
  "-top-3.5 left-0 h-2.5 w-px",
  "top-0 -right-3.5 h-px w-2.5",
  "-top-3.5 right-0 h-2.5 w-px",
  "bottom-0 -left-3.5 h-px w-2.5",
  "-bottom-3.5 left-0 h-2.5 w-px",
  "bottom-0 -right-3.5 h-px w-2.5",
  "-bottom-3.5 right-0 h-2.5 w-px",
] as const;

/**
 * A canvas can't read a CSS variable or wait for a typeface. This reads the family off an element that wears it, and
 * says when the letters in `words` are here (an accented name can need a file of its own).
 */
function useFont(probe: RefObject<HTMLSpanElement | null>, stack: string, words: string): { family: string | null; loaded: number } {
  const [font, setFont] = useState<{ family: string | null; loaded: number }>({ family: null, loaded: 0 });
  useEffect(() => {
    let wanted = true;
    const family = getComputedStyle(probe.current!).fontFamily;
    const weights = [400, 500, 600].map((w) => `${w} 20px ${family}`);
    if (font.family === family && weights.every((w) => document.fonts.check(w, words))) return;
    void Promise.allSettled(weights.map((w) => document.fonts.load(w, words))).then(() => {
      if (wanted) setFont((f) => ({ family, loaded: f.loaded + 1 }));
    });
    return () => {
      wanted = false;
    };
  }, [probe, stack, words, font.family]);
  return font;
}

function useLogo(id: string | null): Logo | null {
  const [logo, setLogo] = useState<Logo | null>(null);
  useEffect(() => {
    if (!id) return;
    const image = new Image();
    image.onload = () => setLogo(trimmed(image));
    image.src = `/api/brand/assets/${id}`;
    return () => {
      image.onload = null;
    };
  }, [id]);
  return id ? logo : null;
}
