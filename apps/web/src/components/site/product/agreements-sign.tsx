"use client";

import { clsx } from "clsx";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { siteButton } from "../buttons";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";

/*
 * The visitor signs the sample engagement letter, in the product's own three hands or by drawing, and the certificate
 * below is made out to them. The fingerprint is a real SHA-256 of the letter's text, worked out in the browser, so
 * changing the fee changes it. Nothing here is sent or stored.
 */

const HANDS = [
  { id: "script", label: "Script", font: "font-signature", size: "text-[44px]" },
  { id: "formal", label: "Formal", font: "font-signature-formal", size: "text-[44px]" },
  { id: "casual", label: "Casual", font: "font-signature-casual", size: "text-[42px]" },
] as const;
type Hand = (typeof HANDS)[number]["id"];

const FEE = "$4,500";
const CHANGED = "$45,000";
const letter = (fee: string, name: string) =>
  `Hale & Ortiz will represent ${name} in the dispute with Harbor Point Properties over the lease at 14 Quay Street. The advance fee is ${fee}. It is held in the firm's trust account until it is earned.`;

const dateText = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const timeText = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** A place to sign with a finger, a pen or a mouse. The typed hands are there for anyone who can't draw. */
function Pad({ onInk }: { onInk: (dataUrl: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [inked, setInked] = useState(false);
  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current!;
    const b = c.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * c.width, y: ((e.clientY - b.top) / b.height) * c.height };
  };
  const clear = () => {
    const c = canvas.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    setInked(false);
    onInk(null);
  };
  return (
    <div className="relative">
      <canvas
        ref={canvas}
        width={1000}
        height={300}
        aria-label="Draw your signature here"
        role="img"
        className="block h-[132px] w-full cursor-crosshair touch-none rounded-md bg-white ring-1 ring-line-strong ring-inset"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
        }}
        onPointerMove={(e) => {
          if (!last.current) return;
          const g = canvas.current?.getContext("2d");
          if (!g) return;
          const p = at(e);
          g.strokeStyle = "#14284a";
          g.lineWidth = 6;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(last.current.x, last.current.y);
          g.lineTo(p.x, p.y);
          g.stroke();
          last.current = p;
          if (!inked) setInked(true);
        }}
        onPointerUp={() => {
          last.current = null;
          if (inked) onInk(canvas.current?.toDataURL() ?? null);
        }}
      />
      {inked ? (
        <button type="button" onClick={clear} className="absolute top-2 right-2 h-8 rounded-md bg-white px-3 text-[13px] font-medium text-ink ring-1 ring-line-strong hover:bg-surface">
          Clear
        </button>
      ) : (
        <span className="pointer-events-none absolute inset-0 grid place-items-center text-[14px] text-muted">Draw here</span>
      )}
    </div>
  );
}

function useFingerprint(text: string) {
  const [hash, setHash] = useState("");
  useEffect(() => {
    let stale = false;
    void crypto.subtle?.digest("SHA-256", new TextEncoder().encode(text)).then((d) => {
      if (!stale) setHash([...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""));
    });
    return () => {
      stale = true;
    };
  }, [text]);
  return hash;
}

/** A fingerprint in groups of eight; where it differs from the signed one, it's marked. */
function Fingerprint({ hash, against }: { hash: string; against?: string }) {
  const groups = hash.match(/.{8}/g) ?? [];
  const was = against?.match(/.{8}/g) ?? groups;
  return (
    <span className="grid w-fit grid-cols-2 gap-x-4 gap-y-1 font-mono text-[14px] leading-6 sm:grid-cols-4 sm:text-[15px]">
      {groups.map((g, i) => (
        <span key={i} className={clsx("rounded-[3px] px-1", g === was[i] ? "text-ink" : "bg-[#fde3e7] text-[#8f1127]")}>
          {g}
        </span>
      ))}
    </span>
  );
}

export function SignIt() {
  const [name, setName] = useState("Jordan Ellis");
  const [hand, setHand] = useState<Hand | "draw">("script");
  const [ink, setInk] = useState<string | null>(null);
  const [signedAt, setSignedAt] = useState<Date | null>(null);
  const [fee, setFee] = useState(FEE);
  const who = name.trim() || "Jordan Ellis";
  const look = HANDS.find((h) => h.id === hand);
  const signedHash = useFingerprint(letter(FEE, who));
  const copyHash = useFingerprint(letter(fee, who));
  const tampered = fee !== FEE;
  const ready = hand !== "draw" || ink !== null;

  const signature = look ? (
    <span key={`${hand}${who}`} className={clsx("ink-on inline-block max-w-full truncate px-1 leading-[1.25] text-[#14284a]", look.font, look.size)}>
      {who}
    </span>
  ) : ink ? (
    // eslint-disable-next-line @next/next/no-img-element -- the visitor's own drawing, a data URL.
    <img src={ink} alt="" className="h-[58px] w-auto" />
  ) : null;

  return (
    <>
      <section aria-labelledby="sign-title" className={SECTION_Y}>
        <Shell className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
          <div>
            <h2 id="sign-title" className={H2}>
              Go on, <Soft>sign it.</Soft>
            </h2>
            <p className={clsx(LEDE, "mt-5 max-w-[42ch]")}>
              This is what your client does: type a name and pick a hand, or draw it. No account, no app, nothing to print. What you write here stays on this page.
            </p>
            <label htmlFor="sign-name" className="mt-8 block text-[14.5px] font-medium text-ink">
              Your name
            </label>
            <input
              id="sign-name"
              value={name}
              maxLength={40}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value);
                setSignedAt(null);
              }}
              className="mt-2 h-12 w-full rounded-md bg-white px-4 text-[17px] text-ink ring-1 ring-line-strong outline-none ring-inset focus:ring-2 focus:ring-cta"
            />
            <div role="group" aria-label="How to sign" className="mt-3 grid grid-cols-4 gap-2">
              {HANDS.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  aria-pressed={hand === h.id}
                  aria-label={`${who.split(" ")[0]}, ${h.label.toLowerCase()} hand`}
                  onClick={() => setHand(h.id)}
                  className={clsx(
                    "h-16 overflow-hidden rounded-md bg-white px-2 text-[25px] whitespace-nowrap text-[#14284a] ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                    h.font,
                    hand === h.id ? "ring-2 ring-cta" : "ring-1 ring-line-strong hover:bg-[#f8faff]",
                  )}
                >
                  {who.split(" ")[0]}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={hand === "draw"}
                onClick={() => {
                  setHand("draw");
                  setInk(null);
                  setSignedAt(null);
                }}
                className={clsx(
                  "h-16 rounded-md bg-white text-[15px] font-medium text-ink ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                  hand === "draw" ? "ring-2 ring-cta" : "ring-1 ring-line-strong hover:bg-[#f8faff]",
                )}
              >
                Draw
              </button>
            </div>
            {hand === "draw" ? (
              <div className="mt-3">
                <Pad onInk={setInk} />
              </div>
            ) : null}
            <button type="button" disabled={!ready || signedAt !== null} onClick={() => setSignedAt(new Date())} className={siteButton("primary", "mt-5 w-full disabled:cursor-default disabled:bg-[#dfe6f3] disabled:text-[#46566c] disabled:shadow-none")}>
              {signedAt ? "Signed" : "Finish signing"}
            </button>
          </div>

          <article className="paper px-7 py-10 sm:px-14 sm:py-14">
            <p className="font-serif text-[22px] font-semibold tracking-[-0.02em] text-ink">Hale &amp; Ortiz</p>
            <p className="mt-8 font-serif text-[16px] leading-[1.75] text-ink">Dear {who},</p>
            <p className="mt-4 font-serif text-[16px] leading-[1.75] text-ink">
              Thank you for asking us to help. Hale &amp; Ortiz will represent you in the dispute with Harbor Point Properties over the lease at 14 Quay Street.
            </p>
            <p className="mt-4 font-serif text-[16px] leading-[1.75] text-ink">The advance fee is {FEE}. It&rsquo;s held in the firm&rsquo;s trust account until it&rsquo;s earned.</p>
            <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2">
              <div>
                <div className="flex h-[62px] items-end border-b border-ink/40">
                  <span className="font-signature-formal px-1 text-[40px] leading-[1.2] text-[#14284a]">Dana Hale</span>
                </div>
                <p className="mt-2 text-[13px] text-ink-2">Dana Hale, for the firm</p>
              </div>
              <div>
                <div className={clsx("flex h-[62px] items-end border-b", signedAt ? "border-ink/40" : "border-cta bg-[#eef3ff]")}>{signature}</div>
                <p aria-live="polite" className="mt-2 text-[13px] text-ink-2">
                  {who}
                  {signedAt ? `, signed ${dateText(signedAt)}` : ", your turn to sign"}
                </p>
              </div>
            </div>
          </article>
        </Shell>
      </section>

      <section aria-labelledby="cert-title" className={SECTION_Y}>
        <Shell>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <h2 id="cert-title" className={clsx(H2, "max-w-[17ch]")}>
              Change one figure <Soft>and it shows.</Soft>
            </h2>
            <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>
              Every signed copy carries a certificate with a fingerprint of the exact text that was signed. Try altering the fee after the fact.
            </p>
          </div>

          <div className="paper mt-10 md:mt-12">
            <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="border-b border-line px-7 py-9 sm:px-12 sm:py-12 lg:border-r lg:border-b-0">
                <h3 className="text-[21px] font-semibold tracking-[-0.02em] text-ink">Certificate of completion</h3>
                <dl className="mt-7 grid grid-cols-[84px_minmax(0,1fr)] gap-x-5 gap-y-4 text-[15px] leading-[1.5]">
                  <dt className="text-muted">Who</dt>
                  <dd className="text-ink">{who}, client</dd>
                  <dt className="text-muted">Signed</dt>
                  <dd className="text-ink">{signedAt ? `${dateText(signedAt)} at ${timeText(signedAt)}` : "December 21, 2026 at 4:12 PM"}</dd>
                  <dt className="text-muted">From</dt>
                  <dd className="text-ink">IP 203.0.113.24, Safari on iPhone</dd>
                  <dt className="text-muted">Agreed to</dt>
                  <dd className="text-ink">Sign electronically, before the first field</dd>
                </dl>
                <div className="mt-9 flex h-[88px] items-end border-b border-ink/40">{signature}</div>
                <p className="mt-2 text-[13px] text-ink-2">The signature, as {who} made it</p>
              </div>
              <div className="px-7 py-9 sm:px-12 sm:py-12">
                <p className="font-serif text-[18px] leading-[1.6] text-ink sm:text-[21px]">
                  &ldquo;The advance fee is <span className={clsx("rounded-[4px] px-1.5 py-0.5", tampered ? "bg-[#fde3e7] text-[#8f1127]" : "bg-[#e6edff] text-[#1739a8]")}>{fee}</span>. It&rsquo;s held in the firm&rsquo;s trust account until it&rsquo;s earned.&rdquo;
                </p>
                <button type="button" onClick={() => setFee(tampered ? FEE : CHANGED)} className={siteButton("secondary", "mt-5")}>
                  {tampered ? `Put it back to ${FEE}` : `Change the fee to ${CHANGED}`}
                </button>
                <dl className="mt-8 flex min-h-[170px] flex-col gap-5">
                  <div>
                    <dt className="mb-1.5 text-[14px] text-muted">Fingerprint when signed</dt>
                    <dd className="min-h-14">
                      <Fingerprint hash={signedHash} />
                    </dd>
                  </div>
                  <div>
                    <dt className="mb-1.5 text-[14px] text-muted">Fingerprint of this copy</dt>
                    <dd className="min-h-14">
                      <Fingerprint hash={copyHash} against={signedHash} />
                    </dd>
                  </div>
                </dl>
                <p aria-live="polite" className="mt-6 flex items-center gap-2.5 text-[16px] font-medium text-ink">
                  {tampered ? <CircleAlert className="size-5 text-danger-mark" aria-hidden="true" /> : <CircleCheck className="size-5 text-ok-mark" aria-hidden="true" />}
                  {tampered ? "This isn’t what was signed." : "This is exactly what was signed."}
                </p>
              </div>
            </div>
          </div>
        </Shell>
      </section>
    </>
  );
}
