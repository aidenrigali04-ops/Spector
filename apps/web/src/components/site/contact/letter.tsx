"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { sendLetter, type TalkResult } from "../actions";
import { siteButton } from "../buttons";
import { Shell } from "../heading";
import { SITE_LINKS } from "../links";
import { EnvelopeFlap, EnvelopeFront, EnvelopeInside, EnvelopePocket, Seal } from "./envelope";
import { aboutFirm, FIRM_SIZES, isTopic, TOPICS, topicLabel, type TopicId } from "./topics";
import "./contact.css";

/*
 * The Contact page's form is a letter. The visitor fills in its blanks; Send slides it into the envelope behind it, the
 * flap shuts, and the envelope turns over, addressed and postmarked. The words beside it change the moment the letter is
 * saved, so nobody waits for the picture. /contact?about=problem opens it on that subject.
 */

interface Letter {
  name: string;
  firm: string;
  /** Null until they choose: the address may have chosen for them. */
  topic: TopicId | null;
  size: string;
  message: string;
  email: string;
}
type Field = "name" | "message" | "email";

const BLANK: Letter = { name: "", firm: "", topic: null, size: "", message: "", email: "" };
/** How long the folding takes, all told: the last step in contact.css ends here. */
const FOLD_MS = 2450;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const never = () => () => {};
const today = () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const postmarked = () => new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const search = () => window.location.search;
const none = () => "";

function check(l: Letter, topic: TopicId): Partial<Record<Field, string>> {
  const wrong: Partial<Record<Field, string>> = {};
  if (!l.name.trim()) wrong.name = "Fill in your name.";
  if (!l.message.trim() && !aboutFirm(topic)) wrong.message = "Write a line or two, so we know how to help.";
  if (!l.email.trim()) wrong.email = "Fill in your email, so we can write back.";
  else if (!EMAIL.test(l.email.trim())) wrong.email = "Check your email address.";
  return wrong;
}

export function ContactHero() {
  const [sheet, setSheet] = useState({ n: 0, start: BLANK });
  return <Desk key={sheet.n} start={sheet.start} again={(l) => setSheet((s) => ({ n: s.n + 1, start: { ...l, message: "" } }))} />;
}

function Desk({ start, again }: { start: Letter; again: (l: Letter) => void }) {
  const [state, send, pending] = useActionState<TalkResult | null, FormData>(sendLetter, null);
  const [l, setL] = useState(start);
  const [tried, setTried] = useState(false);
  /** The letter as it was last sent: what the server said about it holds until something changes. */
  const [asSent, setAsSent] = useState<Letter | null>(null);
  const [arrived, setArrived] = useState(false);
  const [was, setWas] = useState(0);
  const hero = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const date = useSyncExternalStore(never, today, none);
  const postmark = useSyncExternalStore(never, postmarked, none);
  const about = new URLSearchParams(useSyncExternalStore(never, search, none)).get("about");
  const topic = l.topic ?? (isTopic(about) ? about : "price");
  const sent = state?.ok === true;

  const set = (k: keyof Letter) => (value: string) => setL((x) => ({ ...x, [k]: value }));
  const said = state && !state.ok && asSent === l ? state.errors : {};
  const wrong: Partial<Record<Field | "form", string>> = { ...(tried ? check(l, topic) : {}), ...said };
  const messages = Object.values(wrong);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const first = (["name", "message", "email"] as const).find((k) => check(l, topic)[k]);
    // Sent by hand, not by the form's action: React empties a form once its action answers, even when the answer is no.
    e.preventDefault();
    setTried(true);
    if (first) {
      (e.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus();
      return;
    }
    setAsSent(l);
    setWas(hero.current?.offsetHeight ?? 0);
    const letter = new FormData(e.currentTarget);
    startTransition(() => send(letter));
  };

  useEffect(() => {
    if (!sent) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    title.current?.focus({ preventScroll: true });
    if ((hero.current?.getBoundingClientRect().top ?? 0) < -40) hero.current?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    const done = setTimeout(() => setArrived(true), still ? 0 : FOLD_MS);
    return () => clearTimeout(done);
  }, [sent]);

  const front = <EnvelopeFront name={l.name.trim()} firm={l.firm.trim()} about={topicLabel(topic)} email={l.email.trim()} date={postmark} />;

  return (
    <section ref={hero} aria-labelledby="page-title" className="contact-hero" style={{ "--was": sent ? `${was}px` : "auto" } as CSSProperties}>
      <Clouds name="pricing" className="contact-sky" />
      <Shell className="relative grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="lg:pt-16">
          <h1 ref={title} id="page-title" tabIndex={-1} className="text-[42px] leading-[1.02] font-medium tracking-[-0.045em] text-balance text-white outline-none sm:text-[56px] lg:text-[64px]">
            {sent ? (
              <>
                It&rsquo;s on its <em className="font-serif font-normal tracking-[-0.03em]">way</em>.
              </>
            ) : (
              <>
                Write to us. <br />A <em className="font-serif font-normal tracking-[-0.03em]">person</em> <br />
                writes back.
              </>
            )}
          </h1>
          {sent ? (
            <>
              <p className="mt-5 max-w-[38ch] text-[17px] leading-[1.6] text-white">
                We&rsquo;ll reply to <b className="font-semibold break-words">{l.email.trim()}</b>, usually within a working day.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href={SITE_LINKS.demo} className={siteButton("white")}>
                  Try the sample firm
                </Link>
                <button type="button" onClick={() => again({ ...l, topic })} className={siteButton("glass")}>
                  Write another letter
                </button>
              </div>
            </>
          ) : (
            <p className="mt-5 max-w-[38ch] text-[17px] leading-[1.6] text-white">
              Get a price for your firm, ask how something works, or tell us what doesn&rsquo;t. We reply by email, usually within a working day.
            </p>
          )}
        </div>

        <div className="mail-room">
          {arrived ? (
            <div className="mail-sent">{front}</div>
          ) : (
            <div className="mail" data-sending={sent || undefined}>
              <div className="mail-flip">
                <div className="mail-back">
                  <span className="env env-inside">
                    <EnvelopeInside />
                  </span>
                  <span className="env-flap">
                    <EnvelopeFlap />
                  </span>
                  <div className="sheet-clip">
                    <form action={send} onSubmit={onSubmit} noValidate inert={sent} aria-label="Your letter to Spector" className="sheet">
                      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
                        <label>
                          Website <input name="website" tabIndex={-1} autoComplete="off" />
                        </label>
                      </div>
                      <p className="flex flex-wrap-reverse items-baseline justify-between gap-x-4">
                        <span className="text-[1.38em] leading-tight whitespace-nowrap">Dear Spector,</span>
                        <span className="ml-auto text-[0.76em] whitespace-nowrap text-ink-2">{date}</span>
                      </p>
                      <p className="mt-[0.55em]">
                        My name is{" "}
                        <Blank name="name" label="Your name" value={l.name} onChange={set("name")} hint="your name" autoComplete="name" maxLength={120} wrong={wrong.name} />{" "}
                        and I&rsquo;m at{" "}
                        <Blank name="firm" label="Your firm (optional)" value={l.firm} onChange={set("firm")} hint="your firm, if any" autoComplete="organization" maxLength={200} after="." />{" "}
                        I&rsquo;m writing about{" "}
                        <Choice name="topic" label="What it’s about" value={topic} onChange={(v) => set("topic")(v)} after=".">
                          {TOPICS.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </Choice>
                        {aboutFirm(topic) ? (
                          <>
                            {" "}
                            It&rsquo;s{" "}
                            <Choice name="teamSize" label="How many people" value={l.size} onChange={set("size")} after=".">
                              <option value="">how many people?</option>
                              {FIRM_SIZES.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </Choice>
                          </>
                        ) : null}
                      </p>
                      {topic === "lawyer" ? (
                        <p className="mt-2 border-l-2 border-cta pl-4 font-sans text-[14.5px] leading-[1.55] text-ink-2">
                          We make software, so we can&rsquo;t choose a lawyer for you or give advice.{" "}
                          <Link href={SITE_LINKS.directory} className="font-medium text-cta-ink underline underline-offset-4">
                            Search the directory
                          </Link>{" "}
                          to find one yourself.
                        </p>
                      ) : null}
                      <label htmlFor="letter-message" className="sr-only">
                        Your message{aboutFirm(topic) ? " (optional)" : ""}
                      </label>
                      <textarea
                        id="letter-message"
                        name="message"
                        rows={3}
                        value={l.message}
                        onChange={(e) => set("message")(e.target.value)}
                        placeholder={TOPICS.find((t) => t.id === topic)!.prompt}
                        maxLength={2000}
                        aria-invalid={wrong.message ? true : undefined}
                        aria-describedby={wrong.message ? "letter-wrong" : undefined}
                        className="ruled"
                      />
                      <p className="mt-[0.35em]">
                        You can write back to me at{" "}
                        <Blank name="email" type="email" label="Your email" value={l.email} onChange={set("email")} hint="you@yourfirm.com" autoComplete="email" maxLength={254} wrong={wrong.email} after="." />
                      </p>
                      <div className="mt-[0.7em] flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                        <p className="min-w-0 leading-tight">
                          Yours,
                          <span aria-hidden="true" className={clsx("mt-1 block h-[1.35em] max-w-[11em] truncate pr-2 font-signature text-[1.75em] leading-[1.35]", l.name.trim() ? "text-[#1d49cf]" : "text-transparent")}>
                            {l.name.trim() || "."}
                          </span>
                        </p>
                        <button type="submit" disabled={pending} className={siteButton("primary", "h-12! px-7! font-sans disabled:opacity-60 max-sm:w-full")}>
                          {pending ? "Sending…" : "Send letter"}
                        </button>
                      </div>
                      <p id="letter-wrong" role="alert" className="mt-3 font-sans text-[14.5px] leading-[1.5] text-danger empty:hidden">
                        {messages.join(" ")}
                      </p>
                      <p className="mt-3 font-sans text-[13px] leading-[1.5] text-muted">Please leave out anything confidential about a case.</p>
                    </form>
                  </div>
                  <span className="env env-pocket">
                    <EnvelopePocket />
                  </span>
                  {sent ? <Seal /> : null}
                </div>
                {sent ? <div className="mail-front">{front}</div> : null}
              </div>
            </div>
          )}
        </div>
      </Shell>
      <Clouds name="pricing-front" className="contact-bank" />
    </section>
  );
}

/** Pricing's sky the other way round. The near clouds are a second layer, so the envelope stands in them. */
function Clouds({ name, className }: { name: "pricing" | "pricing-front"; className: string }) {
  const set = [960, 1600, 2400].map((w) => `/site/scenes/${name}-${w}.avif ${w}w`).join(", ");
  return (
    <span aria-hidden="true" className={className}>
      <picture>
        <source type="image/avif" srcSet={set} sizes="(max-width: 1100px) 1500px, 115vw" />
        <img src={`/site/scenes/${name}-1600.webp`} alt="" width={1600} height={name === "pricing" ? 900 : 387} fetchPriority="high" decoding="sync" />
      </picture>
    </span>
  );
}

/** One blank in the sentence. It grows with what's typed; `after` stays on its line. */
function Blank({ name, label, value, onChange, hint, wrong, after, ...rest }: { name: string; label: string; value: string; onChange: (v: string) => void; hint: string; wrong?: string; after?: ReactNode; type?: string; autoComplete: string; maxLength: number }) {
  return (
    <span className="blank-room">
      <label htmlFor={`letter-${name}`} className="sr-only">
        {label}
      </label>
      <input
        id={`letter-${name}`}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={hint}
        aria-invalid={wrong ? true : undefined}
        aria-describedby={wrong ? "letter-wrong" : undefined}
        className="blank"
        style={{ "--n": Math.max(value.length, hint.length) } as CSSProperties}
        {...rest}
      />
      {after}
    </span>
  );
}

function Choice({ name, label, value, onChange, after, children }: { name: string; label: string; value: string; onChange: (v: string) => void; after?: ReactNode; children: ReactNode }) {
  return (
    <span className="blank-room">
      <label htmlFor={`letter-${name}`} className="sr-only">
        {label}
      </label>
      <select id={`letter-${name}`} name={name} value={value} onChange={(e) => onChange(e.target.value)} className={clsx("blank blank-choice", !value && "blank-empty")}>
        {children}
      </select>
      {after}
    </span>
  );
}
