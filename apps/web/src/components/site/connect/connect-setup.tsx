"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { ASSISTANTS, AUTOMATIC_INSTRUCTION, TRY_PROMPT, type AssistantSetup } from "@/lib/connector/assistants";
import { siteButton } from "../buttons";
import { FRAME, FRAME_SHADOW } from "../frame";
import { SITE_LINKS } from "../links";

type SetupLink = { state: "live"; url: string; daysLeft: number; connected: boolean } | { state: "ended" } | { state: "none" };

const POLL_MS = 3000;
/** After this long with no first check, the page stops asking and says what to look at. */
const GIVE_UP_MS = 5 * 60_000;

const days = (n: number) => (n === 1 ? "Works for 1 more day" : `Works for ${n} days`);

async function readLink(method: "GET" | "POST"): Promise<SetupLink | { error: string }> {
  try {
    const res = await fetch("/api/connector/link", { method, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { link?: SetupLink; error?: string };
    if (res.ok && body.link) return body.link;
    return { error: body.error ?? "Your link couldn't be made right now. Please try again." };
  } catch {
    return { error: "Your link couldn't be made right now. Please try again." };
  }
}

/** Copies `text` and says so for a moment. False where the browser won't allow it (the text stays on screen to select). */
function useCopy(): [string | null, (key: string, text: string) => Promise<void>] {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);
  const copy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied(`${key}:failed`);
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 2400);
  }, []);
  return [copied, copy];
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid gap-x-8 gap-y-3 border-b border-line-strong py-7 last:border-b-0 md:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] md:py-8">
      <h3 className="flex items-baseline gap-3 text-[22px] leading-[1.25] font-medium tracking-[-0.028em] text-ink md:text-[24px]">
        <span aria-hidden="true" className="grid size-7 shrink-0 translate-y-[-2px] place-items-center rounded-full bg-ink text-[13px] font-semibold text-paper">
          {n}
        </span>
        {title}
      </h3>
      <div className="min-w-0 text-[16px] leading-[1.6] text-ink-2">{children}</div>
    </li>
  );
}

function CopyBox({ id, text, label, copied, onCopy, mono = false }: { id: string; text: string; label: string; copied: string | null; onCopy: (key: string, text: string) => void; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <p
        className={clsx(
          "min-w-0 flex-1 rounded-md border border-line-strong bg-paper px-4 py-3 text-[14.5px] leading-[1.55] whitespace-pre-wrap text-ink select-all",
          mono && "font-mono text-[13px] break-all",
        )}
      >
        {text}
      </p>
      <button type="button" onClick={() => onCopy(id, text)} className={siteButton("secondary", "shrink-0 sm:w-[132px]")}>
        {copied === id ? "Copied" : label}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied === id ? "Copied." : copied === `${id}:failed` ? "Select the text and copy it." : ""}
      </span>
    </div>
  );
}

export function ConnectSetup() {
  const [assistant, setAssistant] = useState<AssistantSetup>(ASSISTANTS[0]!);
  const [link, setLink] = useState<SetupLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  /** The link the page stopped waiting on; a new link starts the wait again. */
  const [gaveUpOn, setGaveUpOn] = useState<string | null>(null);
  const [copied, copy] = useCopy();

  // This browser's link, if it already has one: it is shown again, never made twice.
  useEffect(() => {
    let live = true;
    void readLink("GET").then((got) => {
      if (live) setLink("error" in got ? { state: "none" } : got);
    });
    return () => {
      live = false;
    };
  }, []);

  const url = link?.state === "live" ? link.url : null;
  const connected = link?.state === "live" && link.connected;
  const gaveUp = url !== null && gaveUpOn === url;

  // Waits for the first check to come through the link.
  useEffect(() => {
    if (!url || connected) return;
    const started = Date.now();
    const timer = window.setInterval(async () => {
      if (Date.now() - started > GIVE_UP_MS) {
        setGaveUpOn(url);
        window.clearInterval(timer);
        return;
      }
      const got = await readLink("GET");
      if (!("error" in got)) setLink(got);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [url, connected]);

  const makeAndCopy = async () => {
    setError(null);
    if (url) return copy("link", url);
    setMaking(true);
    const got = await readLink("POST");
    setMaking(false);
    if ("error" in got) return setError(got.error);
    setLink(got);
    if (got.state === "live") await copy("link", got.url);
  };

  if (link?.state === "ended") {
    return (
      <section aria-labelledby="ended-title" className={clsx(FRAME, FRAME_SHADOW, "mt-12 max-w-[820px] p-7 md:mt-16 md:p-10")}>
        <h2 id="ended-title" className="text-[26px] leading-[1.2] font-medium tracking-[-0.03em] text-ink md:text-[30px]">
          Your 7 days are up.
        </h2>
        <p className="mt-3 max-w-[52ch] text-[16px] leading-[1.6] text-ink-2">Sign in to keep Spector in your assistant. Your assistant will say the same thing the next time it tries to check a draft.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/settings/assistants" className={siteButton("primary")}>
            Sign in to keep going
          </Link>
          <Link href={SITE_LINKS.startFree} className={siteButton("secondary")}>
            Create an account
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Set up the connector" className={clsx(FRAME, FRAME_SHADOW, "mt-10 px-6 md:mt-12 md:px-10")}>
      <ol>
        <Step n={1} title="Pick your assistant">
          <div role="radiogroup" aria-label="Your assistant" className="flex flex-wrap gap-2">
            {ASSISTANTS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={assistant.id === a.id}
                onClick={() => setAssistant(a)}
                className={clsx(
                  "h-11 rounded-md border px-5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                  assistant.id === a.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink hover:bg-[#f8faff]",
                )}
              >
                {a.name}
              </button>
            ))}
          </div>
          {assistant.needs ? <p className="mt-3 max-w-[60ch] text-[14.5px] text-muted">{assistant.needs}</p> : null}
        </Step>

        <Step n={2} title="Copy your link">
          {url ? (
            <CopyBox id="link" text={url} label="Copy my link" copied={copied} onCopy={copy} mono />
          ) : (
            <button type="button" onClick={makeAndCopy} disabled={making || link === null} className={siteButton("primary", "disabled:opacity-60")}>
              {making ? "Making your link" : "Copy my link"}
            </button>
          )}
          <p className="mt-3 text-[14.5px] text-muted">
            {link?.state === "live" ? `${days(link.daysLeft)}. It is yours alone: anyone who has it can use your checks.` : "Works for 7 days. No account."}
          </p>
          <p className="mt-2 text-[14.5px] text-muted">
            Have a Spector account?{" "}
            <Link href="/settings/assistants" className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
              Make a link that doesn&rsquo;t end
            </Link>
            , with every check saved to your history.
          </p>
          {error ? (
            <p role="alert" className="mt-3 text-[15px] text-[#a4262c]">
              {error}
            </p>
          ) : null}
        </Step>

        <Step n={3} title={`Paste it into ${assistant.name}`}>
          {assistant.oneClick && assistant.oneClickLabel ? (
            url ? (
              <a href={assistant.oneClick(url)} className={siteButton("primary", "mb-5")}>
                {assistant.oneClickLabel}
              </a>
            ) : (
              <p className="mb-4 text-[14.5px] text-muted">Copy your link first, and a one-click button appears here.</p>
            )
          ) : null}
          <ol className="list-decimal space-y-2 pl-5 marker:font-medium marker:text-ink">
            {assistant.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </Step>

        <Step n={4} title="Try it">
          <p className="mb-3">Paste this into {assistant.name}. One of the two cases was made up by a chatbot, and Spector should catch it.</p>
          <CopyBox id="try" text={TRY_PROMPT} label="Copy" copied={copied} onCopy={copy} />
          <div aria-live="polite" className="mt-5 flex items-start gap-3 text-[15.5px]">
            <span aria-hidden="true" className={clsx("mt-[7px] size-2.5 shrink-0 rounded-full", connected ? "bg-[#1a7f4b]" : url && !gaveUp ? "animate-pulse bg-[#c58a00]" : "bg-[#b6bfcc]")} />
            {connected ? (
              <p className="font-medium text-ink">Connected. Your first check came through.</p>
            ) : !url ? (
              <p>Once your link is in {assistant.name}, this line tells you it worked.</p>
            ) : gaveUp ? (
              <div>
                <p className="font-medium text-ink">Nothing has come through yet. The usual reasons:</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {assistant.ifNothingHappens.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>Waiting for your first check.</p>
            )}
          </div>
        </Step>

        <Step n={5} title="Make it automatic">
          <p className="mb-3">Optional. Add this line to {assistant.name}’s custom instructions, and legal drafts are checked without your asking.</p>
          <CopyBox id="auto" text={AUTOMATIC_INSTRUCTION} label="Copy" copied={copied} onCopy={copy} />
        </Step>
      </ol>
    </section>
  );
}
