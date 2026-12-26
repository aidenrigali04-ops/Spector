"use client";

import { yearDate } from "@spector/core";
import { dayRange, lastOpen } from "@spector/core/portal";
import { clsx } from "clsx";
import { useEffect, useRef } from "react";
import { seen } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { PortalAgreement, PortalAsk, PortalFirm, PortalHome, PortalUpdate } from "@/server/portal/client";
import { BRAND_LINK, CARD, firmButtonClass, MUTED } from "./firm-page";
import { firstName } from "./names";
import { PortalAccount, useFreshOnReturn } from "./portal-account";
import { PortalFrame } from "./portal-frame";

/*
 * What a client sees once they're signed in: what's waiting for them (to sign, or asked for), where each matter stands
 * (the last thing the firm told them, with what it said before), and what's done. Nothing else of the firm's. An agreement opens through a
 * plain link, asked for when it's pressed: the page never holds a signing link, and nothing fetches one ahead.
 */

/** How long an update is on screen before the firm is told it reached them, and how much of it (a long one never fits). */
const READ_MS = 800;
const READ_PART = 0.2;

export function PortalHomeView({
  address,
  firm,
  home,
  now,
  notice,
}: {
  address: string;
  firm: PortalFirm;
  home: PortalHome;
  /** When it was read, so a date reads the same on the server and here. */
  now: string;
  /** A link made for someone else, or an agreement that isn't theirs to open any more. */
  notice: "link" | "agreement" | null;
}) {
  const page = useSeen(address, home.updates);
  const date = (at: string | null) => (at ? yearDate(new Date(at), new Date(now), firm.time_zone) : null);
  const several = home.clients.length > 1;
  const clientName = (id: string) => home.clients.find((c) => c.id === id)?.name ?? null;
  const waiting = home.agreements.filter((a) => a.state === "theirs" && a.role !== "cc");
  const rest = home.agreements.filter((a) => !waiting.includes(a));
  const open = (a: PortalAgreement) => `/portal/${address}/agreements/${a.id}`;
  const asked = home.requests ?? [];
  const wanted = asked.filter((r) => r.state === "theirs");
  const answered = asked.filter((r) => r.state !== "theirs");
  const request = (r: PortalAsk) => `/portal/${address}/requests/${r.id}`;
  return (
    <PortalFrame firm={firm} account={<PortalAccount address={address} email={home.email} />}>
      <div ref={page} className="flex flex-col gap-8">
        <div>
          <h1 className="text-2xl font-semibold">{home.clients[0] ? `Welcome, ${firstName(home.clients[0].as)}` : "Welcome"}</h1>
          {home.clients.length ? <p className={clsx("mt-1 text-sm", MUTED)}>{home.clients.map((c) => c.name).join(" · ")}</p> : null}
          {notice ? (
            <p role="status" className={clsx(CARD, "mt-4 px-4 py-3 text-sm")}>
              {notice === "link"
                ? "That link was made for a different email address, or doesn't open any more, so it added nothing here."
                : "That agreement isn't open to you any more. Contact the firm if you expected it."}
            </p>
          ) : null}
        </div>

        {waiting.length || wanted.length ? (
          <section aria-labelledby="needs-you">
            <Heading id="needs-you">Needs you</Heading>
            <ul className="mt-3 flex flex-col gap-3">
              {waiting.map((a) => (
                <li key={a.id} className={clsx(CARD, "flex items-center gap-4 p-4 max-sm:flex-col max-sm:items-stretch sm:px-5")}>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-medium">{a.title}</h3>
                    <Meta parts={[several ? clientName(a.client_id) : null, `Sent ${date(a.sent_at)}`, a.expires_at ? `Open until ${date(a.expires_at)}` : null]} />
                  </div>
                  <a href={open(a)} aria-label={`${a.role === "approver" ? "Review and approve" : "Review and sign"} ${a.title}`} className={firmButtonClass("shrink-0")}>
                    {a.role === "approver" ? "Review and approve" : "Review and sign"}
                  </a>
                </li>
              ))}
              {wanted.map((r) => (
                <li key={r.id} className={clsx(CARD, "flex items-center gap-4 p-4 max-sm:flex-col max-sm:items-stretch sm:px-5")}>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-medium break-words">{r.what}</h3>
                    <Meta
                      parts={[several ? clientName(r.client_id) : null, r.matter, r.from && r.to ? dayRange(r.from, r.to) : null, `Open until ${yearDate(lastOpen(r.open_until), new Date(now), firm.time_zone)}`]}
                    />
                    {r.sent_back ? <p className="mt-1 text-sm font-medium text-[#6f4a06]">Sent back to you, with a reason</p> : null}
                  </div>
                  <a href={request(r)} aria-label={`${r.wants === "file" ? "Add it" : "Answer"}: ${r.what}`} className={firmButtonClass("shrink-0")}>
                    {r.wants === "file" ? "Add it" : "Answer"}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {home.updates.length ? (
          <section aria-labelledby="updates">
            <Heading id="updates">Updates</Heading>
            <ul className="mt-3 flex flex-col gap-3">
              {byMatter(home.updates).map(({ key, latest, earlier }) => (
                <li key={key} className={clsx(CARD, "p-4 sm:px-5")}>
                  <h3 className="font-medium">{latest.matter?.name ?? clientName(latest.client_id) ?? firm.firm}</h3>
                  {several && latest.matter ? <Meta parts={[clientName(latest.client_id)]} /> : null}
                  <Update update={latest} date={date(latest.sent_at)!} />
                  {earlier.length ? (
                    <details className="mt-3 border-t border-[#e3e6ec] pt-3">
                      <summary className={clsx("w-fit cursor-pointer text-sm", BRAND_LINK)}>
                        {earlier.length === 1 ? "1 earlier update" : `${earlier.length} earlier updates`}
                      </summary>
                      {earlier.map((u) => (
                        <Update key={u.id} update={u} date={date(u.sent_at)!} />
                      ))}
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {answered.length ? (
          <section aria-labelledby="answered">
            <Heading id="answered">You&apos;ve answered</Heading>
            <ul className={clsx(CARD, "mt-3 divide-y divide-[#e3e6ec]")}>
              {answered.map((r) => (
                <li key={r.id} className="flex items-center gap-4 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium break-words">{r.what}</h3>
                    <Meta parts={[several ? clientName(r.client_id) : null, r.matter, answer(r)]} />
                  </div>
                  <a href={request(r)} aria-label={`View ${r.what}`} className={clsx("shrink-0 text-sm", BRAND_LINK)}>
                    View
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {rest.length ? (
          <section aria-labelledby="agreements">
            <Heading id="agreements">Agreements</Heading>
            <ul className={clsx(CARD, "mt-3 divide-y divide-[#e3e6ec]")}>
              {rest.map((a) => (
                <li key={a.id} className="flex items-center gap-4 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium">{a.title}</h3>
                    <Meta parts={[several ? clientName(a.client_id) : null, standing(a, date)]} />
                  </div>
                  <a href={open(a)} aria-label={`${a.state === "completed" ? "Signed copy of" : "View"} ${a.title}`} className={clsx("shrink-0 text-sm", BRAND_LINK)}>
                    {a.state === "completed" ? "Signed copy" : "View"}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {home.agreements.length || home.updates.length || asked.length ? null : (
          <p className={clsx(CARD, "p-5 text-sm leading-6")}>
            {home.clients.length
              ? `Nothing here yet. When ${firm.firm} sends you something to sign, asks you for something or has an update, you'll find it here.`
              : `You need a new link from ${firm.firm} to see your agreements and updates here. Ask them for one: everything comes back once you've used it.`}
          </p>
        )}
      </div>
    </PortalFrame>
  );
}

const standing = (a: PortalAgreement, date: (at: string | null) => string | null): string =>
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

function Heading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-base font-semibold">
      {children}
    </h2>
  );
}

function Meta({ parts }: { parts: (string | null)[] }) {
  return <p className={clsx("mt-0.5 text-xs leading-5", MUTED)}>{parts.filter(Boolean).join(" · ")}</p>;
}

function Update({ update: u, date }: { update: PortalUpdate; date: string }) {
  return (
    <div data-update={u.id} className="mt-2">
      <p className="text-sm leading-6 whitespace-pre-line">{u.body}</p>
      <p className={clsx("mt-1 flex items-center gap-2 text-xs", MUTED)}>
        <time dateTime={u.sent_at}>{date}</time>
        {u.seen ? null : <span className="rounded-full bg-[var(--brand-soft)] px-2 leading-5 font-medium text-[var(--brand-soft-text)]">New</span>}
      </p>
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
