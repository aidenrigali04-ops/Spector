"use client";

import { MAX_SIGNATURE_IMAGE, type SignatureValue } from "@spector/core/agreements";
import { Eraser } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog, Input, Segmented } from "../../ui";

/*
 * Adopt a signature, as PandaDoc's signing dialog: type it (shown in a hand) or draw it. Once adopted it signs the
 * signer's other signature fields in one click each; initials are adopted on their own.
 */

type Method = "typed" | "drawn";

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
  onAdopt,
  onOpenChange,
}: {
  open: boolean;
  kind: "signature" | "initials";
  /** The signer's name, to start the typed one from. */
  name: string;
  /** The signer's colour's ink, for the line they sign on. */
  ink: string;
  /** The one they adopted before, to change. */
  current: SignatureValue | undefined;
  onAdopt: (value: SignatureValue) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const initials = kind === "initials";
  const [method, setMethod] = useState<Method>(current?.method ?? "typed");
  const [text, setText] = useState(current?.method === "typed" ? current.text : initials ? initialsOf(name) : name);
  const [drawn, setDrawn] = useState<string | null>(current?.method === "drawn" ? current.image : null);

  const ready = method === "typed" ? text.trim().length > 0 : drawn !== null;
  const adopt = () => {
    if (!ready) return;
    onAdopt(method === "typed" ? { method: "typed", text: text.trim().slice(0, 200) } : { method: "drawn", text: initials ? initialsOf(name) : name, image: drawn! });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width={560}
      title={initials ? "Adopt your initials" : "Adopt your signature"}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!ready} onClick={adopt}>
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
            />
            <div className="flex h-28 items-end rounded-md border border-line bg-paper px-5 pb-3">
              <span className="w-full border-b-2 pb-1 font-signature text-[40px] leading-none text-ink" style={{ borderColor: ink }}>
                {text.trim() || " "}
              </span>
            </div>
          </div>
        ) : (
          <DrawPad ink={ink} initial={drawn} onChange={setDrawn} />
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
