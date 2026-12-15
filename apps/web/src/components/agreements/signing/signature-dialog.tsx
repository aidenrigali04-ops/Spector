"use client";

import {
  MAX_SIGNATURE_IMAGE,
  SIGNATURE_STYLE_LABELS,
  SIGNATURE_STYLES,
  type SignatureMethod,
  type SignatureStyle,
  type SignatureValue,
} from "@spector/core/agreements";
import { clsx } from "clsx";
import { Eraser, ImageUp } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Dialog, Input, Segmented } from "../../ui";
import { signatureFont } from "./signature-style";
import { signatureFromFile, UPLOAD_TYPES } from "./signature-upload";

/*
 * Adopt a signature, as PandaDoc's signing dialog: type it (in one of three hands), draw it, or upload a picture of
 * their own. Once adopted it signs the signer's other signature fields in one click each; initials are adopted on
 * their own.
 */

type Method = SignatureMethod;

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0]!)
    .join("")
    .toUpperCase()
    .slice(0, 4);

export function SignatureDialog({
  open,
  kind,
  name,
  ink,
  current,
  like,
  onAdopt,
  onOpenChange,
  onCloseAutoFocus,
}: {
  open: boolean;
  kind: "signature" | "initials";
  /** The signer's name, to start the typed one from. */
  name: string;
  /** The signer's colour's ink, for the line they sign on. */
  ink: string;
  /** The one they adopted before, to change. */
  current: SignatureValue | undefined;
  /** Their other one (the initials they've just done, say): this starts the same way, in the same hand. */
  like?: SignatureValue | undefined;
  onAdopt: (value: SignatureValue) => void;
  onOpenChange: (open: boolean) => void;
  /** Where the keyboard goes once it has closed. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const initials = kind === "initials";
  const [method, setMethod] = useState<Method>((current ?? like)?.method ?? "typed");
  const [text, setText] = useState(current?.method === "typed" ? current.text : initials ? initialsOf(name) : name);
  const hand = current ?? like;
  const [style, setStyle] = useState<SignatureStyle>(hand?.method === "typed" ? (hand.style ?? "script") : "script");
  const [drawn, setDrawn] = useState<string | null>(current?.method === "drawn" ? current.image : null);
  const [uploaded, setUploaded] = useState<string | null>(current?.method === "uploaded" ? current.image : null);

  const ready = method === "typed" ? text.trim().length > 0 : method === "drawn" ? drawn !== null : uploaded !== null;
  const adopt = () => {
    if (!ready) return;
    const who = initials ? initialsOf(name) : name;
    onAdopt(
      method === "typed"
        ? { method: "typed", text: text.trim().slice(0, 200), style }
        : method === "drawn"
          ? { method: "drawn", text: who, image: drawn! }
          : { method: "uploaded", text: who, image: uploaded! },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      width={560}
      title={initials ? "Adopt your initials" : "Adopt your signature"}
      footer={
        <>
          <Button variant="ghost" className="max-lg:min-h-11" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" className="max-lg:min-h-11" disabled={!ready} onClick={adopt}>
            Adopt and {initials ? "initial" : "sign"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented<Method>
          aria-label="How to sign"
          value={method}
          onValueChange={setMethod}
          options={[
            { value: "typed", label: "Type" },
            { value: "drawn", label: "Draw" },
            { value: "uploaded", label: "Upload" },
          ]}
          className="self-start"
        />
        {method === "typed" ? (
          <div className="flex flex-col gap-3">
            <Input
              aria-label={initials ? "Your initials" : "Your full name"}
              value={text}
              maxLength={initials ? 4 : 120}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") adopt();
              }}
              autoFocus
              // 16px on a phone: smaller, and the browser zooms in on it.
              className="max-lg:h-11 max-lg:text-[16px]"
            />
            <StylePicker text={text.trim() || (initials ? initialsOf(name) : name)} ink={ink} value={style} onChange={setStyle} />
          </div>
        ) : method === "drawn" ? (
          <DrawPad ink={ink} initial={drawn} onChange={setDrawn} />
        ) : (
          <UploadPad ink={ink} value={uploaded} onChange={setUploaded} />
        )}
        <p className="text-xs leading-relaxed text-muted">
          By selecting Adopt and {initials ? "initial" : "sign"}, I agree that this is my electronic {initials ? "initials" : "signature"},
          and that it binds me as my handwritten {initials ? "initials" : "signature"} would on this agreement.
        </p>
      </div>
    </Dialog>
  );
}

/** A pad to sign on with a finger, pen or mouse; what's drawn comes back as a PNG, or null when it's clear. */
function DrawPad({ ink, initial, onChange }: { ink: string; initial: string | null; onChange: (png: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(initial === null);
  const before = useRef(initial);

  // Sized for the screen's pixels, so a line is as sharp as the pen; what was drawn before comes back.
  useEffect(() => {
    const initial = before.current;
    const c = canvas.current;
    if (!c) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = c.getBoundingClientRect();
    c.width = Math.round(width * scale);
    c.height = Math.round(height * scale);
    const g = c.getContext("2d");
    if (!g) return;
    g.scale(scale, scale);
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = 2.4;
    g.strokeStyle = "#111827";
    if (initial) {
      const img = new Image();
      img.onload = () => g.drawImage(img, 0, 0, width, height);
      img.src = initial;
    }
  }, []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const finish = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    const png = canvas.current?.toDataURL("image/png") ?? null;
    onChange(png && png.length <= MAX_SIGNATURE_IMAGE ? png : null);
  };
  const clear = () => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (c && g) {
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.restore();
    }
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative rounded-md border border-line bg-paper">
        <canvas
          ref={canvas}
          aria-label="Draw your signature here"
          role="img"
          className="signature-ink block h-40 w-full cursor-crosshair touch-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            last.current = at(e);
            setEmpty(false);
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const g = canvas.current?.getContext("2d");
            const p = at(e);
            if (g && last.current) {
              g.beginPath();
              g.moveTo(last.current.x, last.current.y);
              g.lineTo(p.x, p.y);
              g.stroke();
            }
            last.current = p;
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
          onPointerLeave={finish}
        />
        <span aria-hidden className="pointer-events-none absolute right-5 bottom-8 left-5 border-b-2" style={{ borderColor: ink }} />
        {empty ? (
          <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-faint">
            Sign with your mouse, finger or pen
          </span>
        ) : null}
      </div>
      <Button variant="ghost" size="sm" className="self-end" onClick={clear} disabled={empty}>
        <Eraser aria-hidden />
        Clear
      </Button>
    </div>
  );
}

/** The three hands a typed signature can be written in, each showing their own name, as radio buttons. */
function StylePicker({ text, ink, value, onChange }: { text: string; ink: string; value: SignatureStyle; onChange: (s: SignatureStyle) => void }) {
  const group = useId();
  return (
    <div role="radiogroup" aria-label="Signature style" className="flex flex-col gap-2">
      {SIGNATURE_STYLES.map((s) => (
        <label
          key={s}
          className={clsx(
            "flex cursor-pointer items-end gap-3 rounded-md border bg-paper px-4 pt-2 pb-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            s === value ? "border-cta ring-1 ring-cta" : "border-line hover:border-line-strong",
          )}
        >
          <input type="radio" name={group} value={s} checked={s === value} onChange={() => onChange(s)} className="sr-only" />
          <span className="w-16 shrink-0 pb-1 text-xs text-muted">{SIGNATURE_STYLE_LABELS[s]}</span>
          <span
            className={clsx("min-w-0 flex-1 truncate border-b-2 pb-0.5 text-[34px] leading-tight text-ink", signatureFont(s))}
            style={{ borderColor: s === value ? ink : "transparent" }}
          >
            {text}
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Upload a picture of their own signature: chosen or dropped, its paper taken out and cropped to the ink, shown on
 * the line as it will sign. What went wrong is said plainly, with what to try instead.
 */
function UploadPad({ ink, value, onChange }: { ink: string; value: string | null; onChange: (png: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  // Only the latest picture chosen counts, if two are prepared at once.
  const latest = useRef(0);
  const take = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const r = await signatureFromFile(file);
      if (mine !== latest.current) return;
      if (r.ok) onChange(r.png);
      else setError(r.message);
    } catch {
      if (mine === latest.current) setError("That picture couldn't be opened. Try another.");
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept={UPLOAD_TYPES.join(",")}
        hidden
        aria-label="Picture of your signature"
        onChange={(e) => {
          void take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {value ? (
        <div className="relative flex h-40 items-end justify-center rounded-md border border-line bg-paper px-5 pb-7">
          {/* A data URL made on this page: nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Your uploaded signature" className="signature-ink max-h-28 w-auto max-w-full object-contain" />
          <span aria-hidden className="pointer-events-none absolute right-5 bottom-6 left-5 border-b-2" style={{ borderColor: ink }} />
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(e.dataTransfer.files[0]);
          }}
          className={clsx(
            "flex h-40 flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-6 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            over ? "border-cta bg-cta-soft" : "border-line-strong bg-paper hover:border-cta",
          )}
        >
          <ImageUp aria-hidden className="size-6 text-muted" />
          <span className="text-sm font-medium text-ink">{busy ? "Preparing your signature…" : "Choose a picture of your signature"}</span>
          <span className="text-xs text-muted">or drop it here · PNG, JPEG, WebP or GIF, up to 10 MB</span>
        </button>
      )}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : (
        <p className="text-xs text-muted">Sign on plain, light paper: the paper is taken out, so only your ink is kept.</p>
      )}
      <p role="status" className="sr-only">
        {busy ? "Preparing your signature…" : value ? "Your signature is ready to adopt." : ""}
      </p>
      {value ? (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
            Remove
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            <ImageUp aria-hidden />
            Choose another
          </Button>
        </div>
      ) : null}
    </div>
  );
}
