"use client";

import { clsx } from "clsx";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Shot } from "./types";
import "./help.css";

/*
 * The product's window with a thin cloud over it, and a clearing around the one place to look. The picture is the
 * product's own size; what holds it is smaller, so the "camera" (help.css) moves until that place is in the middle.
 * All of it is arithmetic in CSS from four numbers, so it's right before any script runs, and it glides when they change.
 */

const place = ({ box: [x, y, w, h] }: Shot, zoom = 1) => ({ "--hx": x, "--hy": y, "--hw": w, "--hh": h, "--hz": zoom }) as CSSProperties;

/** Its picture, ready to show. A picture that fails still moves the page on: the words say what to do. */
const ready = (src: string) =>
  new Promise<void>((done) => {
    const img = new Image();
    img.src = src;
    img.decode().then(
      () => done(),
      () => done(),
    );
  });

/** A window that moves from picture to picture. What's under the clearing is `children`: the button to press there. */
export function HelpView({ shot, alt, zoom, eager = false, className, children }: { shot: Shot | null; alt: string; zoom?: number; eager?: boolean; className?: string; children?: ReactNode }) {
  const [on, setOn] = useState({ shot, under: null as Shot | null, zoom });
  const wanted = useRef(shot);
  useEffect(() => {
    wanted.current = shot;
    if (!shot) return;
    let still = true;
    const show = () => still && setOn((now) => (now.shot === shot ? now : { shot, zoom, under: now.shot?.src === shot.src ? now.under : now.shot }));
    if (on.shot?.src === shot.src) show();
    else void ready(shot.src).then(show);
    return () => {
      still = false;
    };
  }, [shot, zoom, on.shot]);

  const now = on.shot;
  if (!now) return <div className={clsx("help-view", className)} />;
  return (
    <div className={clsx("help-view", className)} data-lost={shot ? undefined : ""}>
      <div className="help-cam" style={place(now, on.zoom)}>
        {on.under && on.under.src !== now.src ? <Picture key={on.under.src} src={on.under.src} /> : null}
        <Picture key={now.src} src={now.src} alt={alt} eager={eager} over={Boolean(on.under)} />
        <span aria-hidden="true" className="help-cloud" />
        {children}
      </div>
    </div>
  );
}

function Picture({ src, alt = "", eager = false, over = false }: { src: string; alt?: string; eager?: boolean; over?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed by the recorder.
    <img src={src} alt={alt} width={1280} height={800} fetchPriority={eager ? "high" : "auto"} loading={eager ? "eager" : "lazy"} decoding="async" className={over ? "help-shot help-over" : "help-shot"} />
  );
}

/** One picture that stays as it is: under a step, on a phone or on paper. */
export function HelpStill({ shot, alt, zoom, className }: { shot: Shot; alt: string; zoom?: number; className?: string }) {
  return (
    <div className={clsx("help-view", className)}>
      <div className="help-cam" style={place(shot, zoom)}>
        <Picture src={shot.src} alt={alt} />
        <span aria-hidden="true" className="help-cloud" />
        <span aria-hidden="true" className="help-ring" />
      </div>
    </div>
  );
}
