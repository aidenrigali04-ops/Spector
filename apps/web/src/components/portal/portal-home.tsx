"use client";

import { yearDate } from "@spector/core";
import { dayRange, lastOpen } from "@spector/core/portal";
import { clsx } from "clsx";
import { useEffect, useRef } from "react";
import { seen } from "@/app/(paper)/(portal)/portal/[address]/actions";
import { initialsOf } from "@/components/ui/display";
import type { PortalAgreement, PortalAsk, PortalFirm, PortalHome, PortalLawyers, PortalUpdate } from "@/server/portal/client";
import { BRAND_LINK, CARD, firmButtonClass, MUTED, outlineButtonClass } from "./firm-page";
import { firstName } from "./names";
import { PortalAccount, useFreshOnReturn } from "./portal-account";
import { PortalFrame } from "./portal-frame";
import { OnFile, TodoPicture } from "./portal-pictures";

/*
 * What a client sees once they're signed in: the one thing to do next, large, and whatever else is waiting for them (to
 * sign, or asked for); where each matter stands (the last thing the firm told them, with what it said before); who acts
 * for them; and what's done. Nothing else of the firm's. An agreement opens through a plain link, asked for when it's pressed: the
 * page never holds a signing link, and nothing fetches one ahead.
 */

/** How long an update is on screen before the firm is told it reached them, and how much of it (a long one never fits). */
const READ_MS = 800;
const READ_PART = 0.2;

export function PortalHomeView({
  address,
  firm,
  home,
  lawyers,
  now,
  notice,
}: {
  address: string;
  firm: PortalFirm;
  home: PortalHome;
  lawyers: PortalLawyers | null;
  /** When it was read, so a date reads the same on the server and here. */
  now: string;
  /** A link made for someone else, or an agreement that isn't theirs to open any more. */
  notice: "link" | "agreement" | null;
}) {
  const page = useSeen(address, home.updates);
  const date: Dated = (at) => yearDate(new Date(at), new Date(now), firm.time_zone);
  const several = home.clients.length > 1;
  const clientName = (id: string) => home.clients.find((c) => c.id === id)?.name ?? null;
  const whose = (id: string) => (several ? clientName(id) : null);
  const waiting = [
    ...home.agreements.filter(isTheirs).map((a) => toSign(a, address, whose(a.client_id), date)),
    ...(home.requests ?? []).filter((r) => r.state === "theirs").map((r) => toAnswer(r, address, firm.firm, whose(r.client_id), date)),
  ].sort((a, b) => a.until - b.until);
  const done = finished(home, address, whose, date);
  const fresh = home.updates.filter((u) => !u.seen).length;
  const me = home.clients[0]?.as;
  // Whose portal this is, when that isn't only themselves.
  const clients = home.clients.filter((c) => several || c.name !== c.as).map((c) => c.name);
  return (
    <PortalFrame
      ref={page}
      firm={firm}
      right={<PortalAccount address={address} who={me ?? home.email} />}
      hero={
        <div className="pt-8 md:pt-11">
          <h1 className="text-[clamp(34px,4.4vw,50px)] leading-[1.08] font-semibold tracking-[-0.02em] text-balance break-words">{me ? `Hello, ${firstName(me)}` : "Hello"}</h1>
          {me ? (
            <p className="mt-3 text-[19px] leading-normal">
              {summary(waiting.length, fresh)}
              {/* What's to do comes first, so an update can start below the screen: the firm is told it was read once it's seen. */}
              {fresh ? (
                <>
                  {" "}
                  <a href="#updates" className="rounded-sm font-semibold whitespace-nowrap underline underline-offset-4 outline-offset-2 outline-current focus-visible:outline-2">
                    {fresh === 1 ? "There's a new update" : `There are ${fresh} new updates`}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          {clients.length ? <p className="mt-1 text-[16px] break-words">{clients.join(" · ")}</p> : null}
        </div>
      }
    >
      <div className="flex flex-col gap-14 md:gap-16">
        <div className="flex flex-col gap-4">
          {notice ? (
            <p role="status" className={clsx(CARD, "px-5 py-4 md:px-9 lg:px-11")}>
              {notice === "link"
                ? "That link was made for a different email address, or doesn't open any more, so it added nothing here."
                : "That agreement isn't open to you any more. Contact the firm if you expected it."}
            </p>
          ) : null}
          {waiting.length ? <NeedsYou waiting={waiting} /> : <Quiet firm={firm.firm} home={home} />}
        </div>

        {home.updates.length || lawyers?.lawyers.length ? (
          <div className="flex gap-x-16 gap-y-14 max-lg:flex-col xl:gap-x-18">
            {home.updates.length ? (
              <section id="updates" aria-label="Updates" className="min-w-0 scroll-mt-8 lg:flex-1">
                <ul className="flex flex-col gap-14">
                  {byMatter(home.updates).map(({ key, latest, earlier }) => (
                    <li key={key}>
                      <SectionTitle>{latest.matter?.name ?? clientName(latest.client_id) ?? firm.firm}</SectionTitle>
                      {several && latest.matter ? <p className={clsx("mt-1", MUTED)}>{clientName(latest.client_id)}</p> : null}
                      <div className="mt-5 border-t-2 border-[var(--brand)]">
                        <Update update={latest} date={date(latest.sent_at)} latest />
                      </div>
                      {earlier.length ? (
                        <details>
                          <summary className={clsx("flex min-h-11 w-fit cursor-pointer items-center", BRAND_LINK)}>
                            {earlier.length === 1 ? "1 earlier update" : `${earlier.length} earlier updates`}
                          </summary>
                          {earlier.map((u) => (
                            <div key={u.id} className="border-t border-[#dfe3ea]">
                              <Update update={u} date={date(u.sent_at)} />
                            </div>
                          ))}
                        </details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {lawyers?.lawyers.length ? <YourLawyer {...lawyers} whose={(ids) => (several ? said(...ids.map(clientName)) : null)} /> : null}
          </div>
        ) : null}

        {done.length ? (
          <section aria-labelledby="documents">
            <SectionTitle id="documents">{done.some((d) => d.of === "words") ? "Your documents and answers" : "Your documents"}</SectionTitle>
            <ul className="mt-5 border-t-2 border-[var(--brand)]">
              {done.map((d) => (
                <li key={d.href} className="flex items-center gap-4 border-b border-[#dfe3ea] py-4 max-sm:items-start sm:gap-5">
                  <OnFile of={d.of} />
                  <div className="flex min-w-0 flex-1 gap-x-5 max-sm:flex-col sm:items-center">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg leading-snug font-semibold break-words">{d.title}</h3>
                      <p className={clsx("mt-0.5 break-words", MUTED)}>{d.said}</p>
                    </div>
                    <a href={d.href} aria-label={d.label} className={clsx("inline-flex min-h-11 w-fit shrink-0 items-center", BRAND_LINK)}>
                      {d.act}
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </PortalFrame>
  );
}

type Dated = (at: string) => string;
const said = (...parts: (string | null)[]): string => parts.filter(Boolean).join(" · ");

const COUNT = ["", "One thing needs", "Two things need", "Three things need", "Four things need", "Five things need"];
const summary = (n: number, fresh: number): string => (n ? `${COUNT[n] ?? `${n} things need`} you.` : fresh ? "Nothing needs you." : "You're all caught up.");

/** What the next thing to do, and the word that there's nothing, stand on: over the end of the firm's colour. */
const FIRST_CARD = "rounded-lg bg-white shadow-[0_1px_2px_rgb(14_20_34/0.08),0_18px_40px_-18px_rgb(14_20_34/0.28)]";
const FIRST_TITLE = "text-[clamp(26px,2.8vw,34px)] leading-[1.15] font-semibold tracking-[-0.015em] text-balance break-words";

// ───────────────────────────── what's waiting for them ─────────────────────────────

/** Something to do: large when it's the first, a row when it isn't. */
interface Todo {
  title: string;
  whose: string | null;
  /** When it closes: the first to close comes first, and what stays open last. */
  until: number;
  /** Large, what's above its name and under it. In a row, all its facts together. */
  when: string;
  why: string;
  facts: string;
  sentBack: boolean;
  href: string;
  /** What there is to press, large and in a row, and what a screen reader calls it. */
  act: string;
  shortAct: string;
  named: (act: string) => string;
  /** Asked for, and they can't: said without opening it first. */
  cannot: string | null;
  picture: "photo" | "letter" | "words";
}

/** For what stays open: a number, so two of them compare. */
const NEVER = Number.MAX_SAFE_INTEGER;
const isTheirs = (a: PortalAgreement) => a.state === "theirs" && a.role !== "cc";

function toSign(a: PortalAgreement, address: string, whose: string | null, date: Dated): Todo {
  const approves = a.role === "approver";
  const act = approves ? "Review and approve" : "Review and sign";
  const sent = a.sent_at ? `Sent ${date(a.sent_at)}` : null;
  const open = a.expires_at ? `Open until ${date(a.expires_at)}` : null;
  return {
    title: a.title,
    whose,
    until: a.expires_at ? Date.parse(a.expires_at) : NEVER,
    when: open ?? sent ?? "",
    why: `Ready for you to read and ${approves ? "approve" : "sign"}.`,
    facts: said(whose, sent, open),
    sentBack: false,
    href: `/portal/${address}/agreements/${a.id}`,
    act,
    shortAct: act,
    named: (act) => `${act} ${a.title}`,
    cannot: null,
    picture: "letter",
  };
}

function toAnswer(r: PortalAsk, address: string, firm: string, whose: string | null, date: Dated): Todo {
  const file = r.wants === "file";
  const dates = r.from && r.to ? dayRange(r.from, r.to) : null;
  const open = `Open until ${date(lastOpen(r.open_until).toISOString())}`;
  const why = [`${firm} needs this for ${r.matter}.`, dates ? `It should cover ${dates}.` : null, file ? "Photos from your phone are fine." : "Answer in your own words."];
  return {
    title: r.what,
    whose,
    until: Date.parse(r.open_until),
    when: open,
    why: r.sent_back ? `${firm} sent this back to you, with a reason.` : why.filter(Boolean).join(" "),
    facts: said(whose, r.matter, dates, open),
    sentBack: r.sent_back,
    href: `/portal/${address}/requests/${r.id}`,
    act: r.sent_back ? "See what they need" : file ? "Add a photo or PDF" : "Answer",
    shortAct: r.sent_back ? "See what they need" : file ? "Add it" : "Answer",
    named: (act) => `${act}: ${r.what}`,
    cannot: r.sent_back ? null : file ? "I don't have it" : "I don't know",
    picture: file ? "photo" : "words",
  };
}

function NeedsYou({ waiting }: { waiting: Todo[] }) {
  const [first, ...rest] = waiting as [Todo, ...Todo[]];
  return (
    <section aria-label="Needs you">
      <ul className="flex flex-col gap-4">
        <li className={clsx(FIRST_CARD, "flex flex-col overflow-hidden md:flex-row")}>
          <div className="flex min-w-0 flex-col gap-3.5 p-6 md:flex-[4] md:p-9 lg:p-11">
            <p className="text-[15px] font-semibold text-[var(--brand-soft-text)]">{first.when}</p>
            <h2 className={FIRST_TITLE}>{first.title}</h2>
            <p className="max-w-[46ch] text-[17px] leading-relaxed text-pretty break-words text-[#3d4556]">{first.why}</p>
            {first.whose ? <p className={clsx("break-words", MUTED)}>For {first.whose}</p> : null}
            <div className="mt-3 flex gap-x-3 gap-y-2 max-sm:flex-col sm:flex-wrap">
              <a href={first.href} aria-label={first.named(first.act)} className={firmButtonClass("sm:min-w-[220px]")}>
                {first.act}
              </a>
              {first.cannot ? (
                <a href={`${first.href}?say=none#say-none`} aria-label={first.named(first.cannot)} className={clsx("inline-flex min-h-12 items-center justify-center px-4", BRAND_LINK)}>
                  {first.cannot}
                </a>
              ) : null}
            </div>
          </div>
          <div className="flex justify-center overflow-hidden bg-[var(--brand-soft)] max-md:h-[200px] max-md:items-start md:min-h-[260px] md:flex-[3] md:items-end">
            <TodoPicture of={first.picture} className="max-md:max-w-[240px]" />
          </div>
        </li>
        {rest.map((t) => (
          <li key={t.href} className={clsx(CARD, "flex gap-x-6 gap-y-3.5 p-5 max-sm:flex-col sm:items-center md:px-9 lg:px-11")}>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg leading-snug font-semibold break-words">{t.title}</h2>
              <p className={clsx("mt-0.5 break-words", MUTED)}>{t.facts}</p>
              {t.sentBack ? <p className="mt-1 font-semibold text-[#6f4a06]">Sent back to you, with a reason</p> : null}
            </div>
            <a href={t.href} aria-label={t.named(t.shortAct)} className={outlineButtonClass("shrink-0")}>
              {t.shortAct}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Nothing to do: that it's so, and where the next thing will be. */
function Quiet({ firm, home }: { firm: string; home: PortalHome }) {
  const some = home.agreements.length || home.updates.length || home.requests?.length;
  const [title, then] = !home.clients.length
    ? ["You need a new link", `Ask ${firm} for one to see your agreements and updates here: everything comes back once you've used it.`]
    : some
      ? ["Nothing needs you right now", `When ${firm} needs something from you, it will be the first thing on this page.`]
      : ["Nothing here yet", `When ${firm} sends you something to sign, asks you for something or has an update, you'll find it here.`];
  return (
    <section aria-labelledby="quiet" className={clsx(FIRST_CARD, "p-7 md:p-11")}>
      <h2 id="quiet" className={FIRST_TITLE}>
        {title}
      </h2>
      <p className="mt-2.5 max-w-[56ch] text-[17px] leading-relaxed text-pretty text-[#3d4556]">{then}</p>
    </section>
  );
}

// ───────────────────────────── who acts for them ─────────────────────────────

/** The number is the firm's: beside the one lawyer, or once under several. */
function YourLawyer({ lawyers, phone, whose }: PortalLawyers & { whose: (clients: string[]) => string | null }) {
  const alone = lawyers.length === 1;
  const call = phone ? (
    <a href={`tel:${dialled(phone)}`} className={clsx("inline-flex min-h-10 w-fit items-center", BRAND_LINK)}>
      {phone}
    </a>
  ) : null;
  return (
    <section aria-labelledby="lawyer" className="min-w-0 lg:w-[290px] lg:shrink-0">
      <h2 id="lawyer" className="text-lg leading-snug font-semibold lg:pt-1.5">
        {alone ? "Your lawyer" : "Your lawyers"}
      </h2>
      <ul className="mt-4 flex flex-col gap-6">
        {lawyers.map((l) => {
          const clients = whose(l.clients);
          return (
            <li key={`${l.name} ${l.clients.join(" ")}`} className="flex items-center gap-4.5">
              {/* Drawn, not written: "DO" beside a name is nothing to read out or copy. */}
              <span
                aria-hidden
                data-initials={initialsOf(l.name)}
                className="flex size-[76px] shrink-0 items-center justify-center rounded-full bg-[var(--brand)] text-2xl font-semibold text-[var(--brand-on)] before:content-[attr(data-initials)]"
              />
              <div className="flex min-w-0 flex-col">
                <p className="mb-0.5 font-semibold break-words">{l.name}</p>
                {clients ? <p className={clsx("break-words", MUTED)}>For {clients}</p> : null}
                {alone ? call : null}
                {l.email ? (
                  <a href={`mailto:${l.email}`} aria-label={`Email ${l.name}`} className={clsx("inline-flex min-h-10 w-fit items-center", BRAND_LINK)}>
                    Email {firstName(l.name)}
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {alone ? null : <div className="mt-3">{call}</div>}
    </section>
  );
}

/** What a phone dials: the first number of "(212) 555-0142 x12" or "555-0142 / 555-0143". */
const dialled = (phone: string): string => phone.split(/[x/]/)[0]!.replace(/[^\d+]/g, "");

// ───────────────────────────── what's done ─────────────────────────────

interface Done {
  title: string;
  said: string;
  act: string;
  label: string;
  href: string;
  of: "letter" | "pages" | "words";
}

/** What the firm still has to look at, then the agreements, then what it has accepted. */
function finished(home: PortalHome, address: string, whose: (id: string) => string | null, date: Dated): Done[] {
  const answered = (home.requests ?? []).filter((r) => r.state !== "theirs");
  const request = (r: PortalAsk): Done => ({
    title: r.what,
    said: said(whose(r.client_id), r.matter, answer(r)),
    act: "View",
    label: `View ${r.what}`,
    href: `/portal/${address}/requests/${r.id}`,
    of: r.wants === "file" ? "pages" : "words",
  });
  const agreement = (a: PortalAgreement): Done => ({
    title: a.title,
    said: said(whose(a.client_id), standing(a, date)),
    act: a.state === "completed" ? "Open signed copy" : "View",
    label: a.state === "completed" ? `Open signed copy of ${a.title}` : `View ${a.title}`,
    href: `/portal/${address}/agreements/${a.id}`,
    of: "letter",
  });
  return [
    ...answered.filter((r) => r.state !== "accepted").map(request),
    ...home.agreements.filter((a) => !isTheirs(a)).map(agreement),
    ...answered.filter((r) => r.state === "accepted").map(request),
  ];
}

const standing = (a: PortalAgreement, date: Dated): string =>
  a.state === "completed"
    ? `Signed by everyone${a.completed_at ? ` on ${date(a.completed_at)}` : ""}`
    : a.role === "approver"
      ? "You approved it. Others still have to sign."
      : "You signed it. Others still have to.";

/** Where something they answered stands. */
const answer = (r: PortalAsk): string => {
  switch (r.state) {
    case "accepted":
      return "Done: the firm has what it needs";
    case "none":
      return r.wants === "file" ? "You said you don't have it" : "You said you don't know";
    case "help":
      return "You asked for help";
    default:
      return "Sent. The firm is looking at it";
  }
};

/** Each matter once, by its latest update; what isn't about a matter, by client. */
function byMatter(updates: PortalUpdate[]): { key: string; latest: PortalUpdate; earlier: PortalUpdate[] }[] {
  const groups = new Map<string, PortalUpdate[]>();
  for (const u of updates) {
    const key = u.matter?.id ?? `client:${u.client_id}`;
    groups.set(key, [...(groups.get(key) ?? []), u]);
  }
  return [...groups].map(([key, [latest, ...earlier]]) => ({ key, latest: latest!, earlier }));
}

function SectionTitle({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-[clamp(24px,2.4vw,28px)] leading-tight font-semibold tracking-[-0.015em] text-balance break-words">
      {children}
    </h2>
  );
}

function Update({ update: u, date, latest = false }: { update: PortalUpdate; date: string; latest?: boolean }) {
  return (
    <div data-update={u.id} className={clsx("flex gap-x-7 gap-y-2 max-sm:flex-col", latest ? "py-5.5" : "py-4.5")}>
      <p className={clsx("flex shrink-0 items-start gap-2.5 sm:w-[116px] sm:flex-col sm:gap-1", latest ? "font-semibold" : MUTED)}>
        <time dateTime={u.sent_at}>{date}</time>
        {u.seen ? null : <span className="rounded-[5px] bg-[var(--brand-soft)] px-2 text-sm leading-6 font-semibold text-[var(--brand-soft-text)]">New</span>}
      </p>
      <p className={clsx("max-w-[68ch] min-w-0 flex-1 break-words whitespace-pre-line text-pretty", latest ? "text-[19px] leading-[1.55]" : "text-[17px] leading-relaxed")}>{u.body}</p>
    </div>
  );
}

/**
 * Tells the firm what reached them: each update once it has been on screen a moment, and that they looked, once. An
 * earlier update counts when it's opened.
 */
function useSeen(address: string, updates: PortalUpdate[]) {
  const page = useRef<HTMLDivElement>(null);
  /** Told already: they stay "New" here until the page is read again. */
  const told = useRef(new Set<string>());
  const looked = useRef(false);
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const unseen = new Set(updates.filter((u) => !u.seen).map((u) => u.id));
    const onScreen = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      const ids = [...onScreen].filter((id) => unseen.has(id) && !told.current.has(id));
      if (looked.current && !ids.length) return;
      looked.current = true;
      for (const id of ids) told.current.add(id);
      // Couldn't be told: it's tried again when they come back to it.
      seen(address, ids).catch(() => ids.forEach((id) => told.current.delete(id)));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.update;
          if (id && e.isIntersecting) onScreen.add(id);
          else if (id) onScreen.delete(id);
        }
        clearTimeout(timer);
        timer = setTimeout(tell, READ_MS);
      },
      { threshold: READ_PART },
    );
    observer.observe(root.querySelector("h1")!);
    root.querySelectorAll("[data-update]").forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [address, updates]);
  useFreshOnReturn();
  return page;
}
