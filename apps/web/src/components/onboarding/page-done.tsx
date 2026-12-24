"use client";

import { Check, Copy } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { startTrial, type TrialAnswer } from "@/app/(paper)/(onboarding)/onboarding/done/actions";
import { publishOwnProfile } from "@/app/(paper)/(app)/settings/profile/actions";
import { PersonAvatar } from "@/components/profile/profile-card";
import { siteButton } from "@/components/site/buttons";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "@/components/site/links";
import { HOME_PATH } from "@/lib/site-routing";

export interface PageDoneProps {
  name: string;
  photo: string | null;
  line: string;
  student: boolean;
  /** The page's whole address, to share, and its path here. */
  url: string;
  path: string;
  state: "live" | "waiting" | "saved";
  bar: "verified" | "checking" | "none";
  /** The account was made for this page: the workspace's trial hasn't started. */
  trial: boolean;
  /** What the states' advertising rules say about the page (S7): how many things to look at, and what is missing from it. */
  notes: number;
  missing: string | null;
}

/** One thing first, the link; then, for a lawyer, the workspace behind it. */
export function PageDone(p: PageDoneProps) {
  const first = p.name.trim().split(/\s+/)[0] ?? "";
  const live = p.state === "live";
  const title = live ? `Your page is live, ${first}.` : p.state === "waiting" ? "Your page is waiting for your firm." : "Your page is saved.";
  return (
    <main className="pb-16">
      <section className="mx-auto flex max-w-[640px] flex-col items-center px-5 pt-12 text-center md:pt-16">
        <PersonAvatar name={p.name} photo={p.photo} size={72} />
        <h1 className="mt-5 text-[34px] leading-[1.08] font-medium tracking-[-0.035em] text-balance text-ink sm:text-[44px]">{title}</h1>
        <p className="mt-3 max-w-[46ch] text-[16.5px] leading-7 text-pretty text-ink-2">{nextLine(p)}</p>
        {live ? <ShareLink url={p.url} path={p.path} /> : p.state === "saved" ? <PublishNow notes={p.notes} /> : null}
        {live && p.missing ? (
          <p className="mt-6 max-w-[52ch] rounded-lg bg-surface px-5 py-3.5 text-[15px] leading-6 text-ink-2">
            {p.missing}{" "}
            <Link href="/settings/profile#profile-office" className="font-medium whitespace-nowrap text-cta-ink underline-offset-4 hover:underline">
              Add it now
            </Link>
          </p>
        ) : null}
        {live ? (
          <p className="mt-4 text-[14.5px] text-ink-2">
            <Link href="/settings/profile/share" className="font-medium text-cta-ink underline-offset-4 hover:underline">
              Get your business card and email signature
            </Link>
          </p>
        ) : null}
        <p className="mt-5 text-[14.5px] text-muted">
          <Link href="/settings/profile" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
            Edit my page
          </Link>
          {p.student || !p.trial ? (
            <>
              <span aria-hidden="true" className="px-2.5" />
              <Link href={HOME_PATH} className="underline decoration-line-strong underline-offset-4 hover:text-ink">
                Go to my account
              </Link>
            </>
          ) : null}
        </p>
      </section>
      {p.student ? null : <WorkspaceOffer trial={p.trial} />}
    </main>
  );
}

function nextLine(p: PageDoneProps): string {
  if (p.state === "waiting") return "Its owner or an admin approves pages first. We’ll put it online when they do.";
  if (p.state === "saved") return "Only you can see it. Publish it whenever you’re ready.";
  if (p.student) return "Firms signed in to Spector can find it now. Send the link to anyone you’ve applied to.";
  if (p.bar === "verified") return "It’s in the directory, and requests from it come straight to you.";
  if (p.bar === "checking") return "Share it today. It joins the directory once we’ve checked your bar admission.";
  return "Share it today. Add your bar admission and it can join the directory too.";
}

function ShareLink({ url, path }: { url: string; path: string }) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("yes");
      window.setTimeout(() => setCopied("no"), 2400);
    } catch {
      setCopied("failed");
    }
  };
  return (
    <div className="mt-7 flex w-full flex-col gap-2 sm:flex-row">
      <div className="flex h-12 w-full min-w-0 items-center rounded-md border border-line-strong bg-paper pl-4 sm:flex-1">
        <span className="min-w-0 flex-1 truncate text-left text-[15px] text-ink select-all">{url.replace(/^https?:\/\//, "")}</span>
        <button type="button" onClick={copy} className="flex h-full shrink-0 cursor-pointer items-center gap-1.5 rounded-r-md px-4 text-[14.5px] font-medium text-cta-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-cta">
          {copied === "yes" ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
          {copied === "yes" ? "Copied" : "Copy link"}
        </button>
      </div>
      <a href={path} target="_blank" rel="noopener" className={siteButton("secondary", "h-12!")}>
        View my page
      </a>
      <span role="status" className="sr-only">
        {copied === "yes" ? "Link copied" : copied === "failed" ? "Couldn’t copy. Select the link instead." : ""}
      </span>
    </div>
  );
}

function PublishNow({ notes }: { notes: number }) {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  // The things to look at are on the profile, beside the words they're about, and so is the button.
  if (notes > 0)
    return (
      <div className="mt-7 flex flex-col items-center gap-2">
        <Link href="/settings/profile#profile-publish" className={siteButton("primary", "h-12!")}>
          Look it over and publish
        </Link>
        <p className="text-[14.5px] text-ink-2">{`Your state’s advertising rules raise ${notes === 1 ? "one thing" : `${notes} things`} to look at.`}</p>
      </div>
    );
  return (
    <div className="mt-7 flex flex-col items-center gap-2">
      <button
        type="button"
        disabled={pending}
        className={siteButton("primary", "h-12! cursor-pointer")}
        onClick={() =>
          start(async () => {
            const r = await publishOwnProfile();
            setProblem(r.ok ? null : r.message);
          })
        }
      >
        {pending ? "Publishing…" : "Publish my page"}
      </button>
      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Real screens of the sample firm (public/site/try-*, and -m at a phone's width), each opening where it was taken. */
const SCREENS = [
  { id: "ask", label: "Ask", href: SITE_LINKS.demo, alt: "Spector answering a question about a motion to dismiss, with its sources" },
  { id: "clients", label: "Clients", href: `${SITE_LINKS.demo}/clients`, alt: "The sample firm’s list of clients" },
  { id: "docs", label: "Docs", href: `${SITE_LINKS.demo}/docs`, alt: "Templates and recent documents at the sample firm" },
  { id: "calendar", label: "Calendar", href: `${SITE_LINKS.demo}/calendar`, alt: "A week of meetings and deadlines at the sample firm" },
] as const;

function WorkspaceOffer({ trial }: { trial: boolean }) {
  const [on, setOn] = useState<(typeof SCREENS)[number]["id"]>("ask");
  const [answer, action, pending] = useActionState<TrialAnswer>(startTrial, {});
  const screen = SCREENS.find((s) => s.id === on)!;
  return (
    <section aria-labelledby="offer-title" className="mx-auto mt-14 max-w-[1240px] px-3 md:mt-20 md:px-8">
      <div className="overflow-hidden rounded-[24px] bg-[linear-gradient(180deg,#0a43c4,#1f78f2)] px-5 pt-9 text-white sm:px-8 md:pt-12 lg:px-12">
        <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 id="offer-title" className="max-w-[17ch] text-[30px] leading-[1.08] font-medium tracking-[-0.035em] text-balance sm:text-[40px]">
              Now meet the workspace behind it.
            </h2>
            <p className="mt-3 max-w-[44ch] text-[16.5px] leading-7 text-white">Research, clients, documents and dates in one place.</p>
          </div>
          <div className="flex flex-col gap-2.5 lg:items-end">
            <div className="flex flex-wrap gap-2.5">
              {trial ? (
                <form action={action}>
                  <button type="submit" disabled={pending} className={siteButton("white", "cursor-pointer")}>
                    {pending ? "Opening…" : START_TRIAL}
                  </button>
                </form>
              ) : (
                <Link href={HOME_PATH} className={siteButton("white")}>
                  Open my workspace
                </Link>
              )}
              <Link href={SITE_LINKS.demo} className={siteButton("glass")}>
                Try the sample firm
              </Link>
            </div>
            {trial ? <p className="text-[14px] text-white">{TRIAL_NOTE}</p> : null}
            {answer.message ? (
              <p role="alert" className="text-[14px] font-medium text-white">
                {answer.message}
              </p>
            ) : null}
          </div>
        </div>
        <div role="group" aria-label="Look inside" className="mt-9 flex gap-1 overflow-x-auto">
          {SCREENS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={on === s.id}
              onClick={() => setOn(s.id)}
              className={`h-10 shrink-0 cursor-pointer rounded-md px-4 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-white ${on === s.id ? "bg-white text-ink" : "text-white hover:bg-white/12"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <Link href={screen.href} className="group mt-4 block overflow-hidden rounded-t-xl bg-white shadow-[0_30px_80px_-30px_rgb(4_16_70/0.7)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
          {/* A phone gets the same screen as a phone shows it, so its words can be read. */}
          <picture key={screen.id}>
            <source media="(max-width: 639px)" srcSet={`/site/try-${screen.id}-m.webp`} width={720} height={868} />
            <img src={`/site/try-${screen.id}.webp`} alt={screen.alt} width={1656} height={1000} className="auth-arrive block h-auto w-full" />
          </picture>
        </Link>
      </div>
      <p className="mt-3 px-2 text-[13px] text-muted">Pictures from the sample firm. Its people and cases are made up.</p>
    </section>
  );
}
