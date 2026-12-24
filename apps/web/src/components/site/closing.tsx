"use client";

import { clsx } from "clsx";
import { ArrowUp, CircleAlert, CircleCheck, FileText, TriangleAlert, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { H2, LEDE, Shell, Soft } from "./heading";
import { FIRST_QUESTION_KEY, SITE_LINKS, TRIAL_NOTE } from "./links";

/**
 * The last card on a site page: white, lying half on the page's ground and half on the footer's blue. The words and the
 * one thing to do are on the left; the right shows what the visitor gets for it, running off the card's lower edge.
 */
export function ClosingCard({ titleId, title, lead, note, picture, children }: { titleId: string; title: ReactNode; lead: ReactNode; note: string; picture: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={titleId} className="site-foot-rise pt-10 md:pt-16">
      <Shell>
        <div className="grid grid-cols-1 overflow-hidden rounded-[24px] bg-white shadow-[0_1px_2px_rgb(16_34_54/0.05),0_30px_70px_-44px_rgb(10_30_110/0.5)] lg:grid-cols-2">
          <div className="flex flex-col items-start px-6 py-10 md:p-14 lg:min-h-[540px] lg:justify-center lg:pr-10">
            <h2 id={titleId} className={H2}>
              {title}
            </h2>
            <p className={clsx(LEDE, "mt-4 max-w-[42ch]")}>{lead}</p>
            {children}
            <p className="mt-6 text-[13.5px] text-muted">{note}</p>
          </div>
          <div className="relative min-w-0 overflow-hidden bg-[#e9effd] px-5 pt-8 max-lg:h-[380px] sm:px-10 sm:pt-12 lg:pr-0 lg:pl-12">
            <div className="h-full overflow-hidden rounded-t-2xl bg-paper shadow-[0_0_0_1px_rgb(16_34_54/0.06),0_24px_60px_-30px_rgb(24_48_120/0.45)] lg:rounded-tr-none">{picture}</div>
          </div>
        </div>
      </Shell>
    </section>
  );
}

type Tone = "danger" | "warn" | "ok" | "plain";
const TONE: Record<Tone, { Icon: LucideIcon; mark: string; text: string }> = {
  danger: { Icon: CircleAlert, mark: "text-danger-mark", text: "text-danger" },
  warn: { Icon: TriangleAlert, mark: "text-warn-mark", text: "text-warn" },
  ok: { Icon: CircleCheck, mark: "text-ok-mark", text: "text-ok" },
  plain: { Icon: FileText, mark: "text-muted", text: "text-ink-2" },
};

/** What can be asked, and the start of what Spector says back. The papers and cases are samples. */
const EXAMPLES: { ask: string; answer: string; rows: { tone: Tone; title: string; body: string; at: string }[]; source: string }[] = [
  {
    ask: "Summarize this lease and flag the risks",
    answer: "A five-year lease of the ground floor, at $6,200 a month. Three clauses need a closer look.",
    rows: [
      { tone: "danger", title: "Rent can rise without a cap", body: "The landlord sets the increase each January.", at: "Page 3" },
      { tone: "warn", title: "It renews by itself", body: "You have to say no 90 days before it ends.", at: "Page 11" },
      { tone: "warn", title: "Entry without notice", body: "There’s no notice period, even for viewings.", at: "Page 6" },
    ],
    source: "Lease agreement.pdf, 22 pages",
  },
  {
    ask: "Check the citations in my brief",
    answer: "I checked all four against the opinions. Three need you before this is filed.",
    rows: [
      { tone: "danger", title: "Alder v. Westbrook", body: "You wrote “sent”. The opinion says “received”.", at: "Quote differs" },
      { tone: "danger", title: "In re Calloway Trust", body: "No reported opinion matches this citation.", at: "No such case" },
      { tone: "warn", title: "Harlow v. Pine Ridge Co.", body: "Cited at 214. The passage is on 219.", at: "Wrong page" },
      { tone: "ok", title: "Mercer v. Dunmore Supply", body: "The case, page and point all match.", at: "Verified" },
    ],
    source: "Reply brief, draft 3",
  },
  {
    ask: "Draft an engagement letter",
    answer: "Here’s a draft from your firm’s template and the intake form. It waits for you before it goes anywhere.",
    rows: [
      { tone: "plain", title: "Who we represent", body: "Jordan Ellis, and no one else in the household.", at: "Section 1" },
      { tone: "plain", title: "What we’ll do", body: "The dispute with Harbor Point Properties.", at: "Section 2" },
      { tone: "warn", title: "Your fee", body: "The form doesn’t say, so I left this for you.", at: "Section 4" },
    ],
    source: "Engagement letter, draft 1",
  },
];

function Answer({ example }: { example: (typeof EXAMPLES)[number] }) {
  return (
    <div aria-live="polite" className="flex flex-col gap-4 px-5 pt-5 text-[14px] leading-[1.5] text-ink sm:px-7 sm:pt-7">
      <p className="ml-auto max-w-[85%] rounded-xl bg-surface px-4 py-2.5">{example.ask}</p>
      <p className="flex items-center gap-2 font-semibold">
        <SpectorMark size={20} /> Spector
      </p>
      <p className="-mt-1 max-w-[46ch] text-[15px]">{example.answer}</p>
      <ul className="border-t border-line">
        {example.rows.map((r) => {
          const t = TONE[r.tone];
          return (
            <li key={r.title} className="flex gap-3 border-b border-line py-3">
              <t.Icon className={clsx("mt-0.5 size-4 shrink-0", t.mark)} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <b className="block font-medium">{r.title}</b>
                <span className="block text-[13.5px] text-ink-2">{r.body}</span>
              </span>
              <span className={clsx("shrink-0 text-[12.5px]", t.text)}>{r.at}</span>
            </li>
          );
        })}
      </ul>
      <p className="flex items-center gap-2 text-[13px] text-muted">
        <FileText className="size-3.5" aria-hidden="true" /> {example.source}
      </p>
    </div>
  );
}

/**
 * The landing page's last card: a composer. What the visitor types is kept in this tab (never in the URL, since a
 * legal question can be private) and waits in the real composer after sign-up and onboarding.
 */
export function Closing() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [shown, show] = useState(0);
  const go = (question: string) => {
    try {
      if (question.trim()) sessionStorage.setItem(FIRST_QUESTION_KEY, question.trim().slice(0, 2000));
    } catch {
      // Private browsing may refuse storage; the question is a convenience, sign-up still works.
    }
    router.push(SITE_LINKS.startFree);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(text);
  };
  return (
    <ClosingCard
      titleId="ask-title"
      title={
        <>
          What would you <Soft>ask Spector?</Soft>
        </>
      }
      lead="Type it here. It’ll be waiting in your workspace when you’ve signed up."
      note={`${TRIAL_NOTE} The answers shown are samples.`}
      picture={<Answer example={EXAMPLES[shown]!} />}
    >
      <form onSubmit={submit} className="mt-7 w-full max-w-[500px]">
        <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-paper p-1.5 pl-4 focus-within:shadow-focus">
          <label htmlFor="first-question" className="sr-only">
            Your question
          </label>
          <textarea
            id="first-question"
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                go(text);
              }
            }}
            placeholder="Ask about a contract or a case"
            className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-[16px] leading-6 text-ink outline-none placeholder:text-muted"
          />
          <button
            type="submit"
            aria-label="Start a free trial with this question"
            className="site-blue grid size-11 shrink-0 place-items-center rounded-md text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
          >
            <ArrowUp className="size-5" />
          </button>
        </div>
      </form>
      <ul aria-label="Example questions" className="mt-3 w-full max-w-[500px]">
        {EXAMPLES.map((x, i) => (
          <li key={x.ask} className="border-b border-line last:border-b-0">
            <button
              type="button"
              aria-pressed={i === shown}
              onClick={() => {
                setText(x.ask);
                show(i);
              }}
              className={clsx(
                "flex w-full items-center gap-3 rounded-md px-1 py-3 text-left text-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-cta",
                i === shown ? "font-medium text-cta-ink" : "text-ink-2 hover:text-ink",
              )}
            >
              <span aria-hidden="true" className={clsx("size-1.5 shrink-0 rounded-full", i === shown ? "bg-cta" : "bg-[#c6cfdc]")} />
              {x.ask}
            </button>
          </li>
        ))}
      </ul>
    </ClosingCard>
  );
}
