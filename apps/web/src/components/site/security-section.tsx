import { clsx } from "clsx";
import { BookOpenText, EyeOff, KeyRound, LockKeyhole, Send, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { Face, IconTile } from "./frame";
import { SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";

/*
 * Confidentiality, shown as the two screens an owner would open: who can see a matter, and what happened on it. Every
 * claim here is something Spector does today; there are no certificates or badges.
 */

const PEOPLE: { i: string; tint: "navy" | "blue" | "pale" | "grey"; name: string; role: string; access: string; walled?: boolean }[] = [
  { i: "DH", tint: "navy", name: "Dana Hale", role: "Partner, owner", access: "Full access" },
  { i: "PS", tint: "blue", name: "Priya Shah", role: "Associate", access: "Can edit" },
  { i: "LM", tint: "pale", name: "Lee Moran", role: "Paralegal", access: "Can view" },
  { i: "TB", tint: "grey", name: "Theo Brandt", role: "Worked for Harbor Point in 2024", access: "Walled off", walled: true },
];

function Access() {
  return (
    <div className="absolute inset-x-4 top-5 sm:inset-x-6">
      <div className="rounded-xl bg-paper shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_14px_32px_-18px_rgb(24_48_120/0.32)]">
        <p className="flex h-11 items-center gap-2 border-b border-line px-4 text-[13px] font-semibold">
          <LockKeyhole className="size-4 text-cta" strokeWidth={1.75} /> Who can see this matter
        </p>
        <ul>
          {PEOPLE.map((p) => (
            <li key={p.name} className={clsx("flex h-[54px] items-center gap-3 px-4", p.walled ? "mt-1 border-t border-dashed border-[#f0b9c3] bg-[#fff8f9] last:rounded-b-xl" : "")}>
              <Face initials={p.i} tint={p.tint} />
              <span className="min-w-0 flex-1 leading-[1.35]">
                <b className="block truncate text-[13px] font-semibold">{p.name}</b>
                <span className="block truncate text-[11.5px] text-muted">{p.role}</span>
              </span>
              <span className={clsx("flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium", p.walled ? "bg-danger-soft text-danger" : "bg-surface text-ink-2")}>
                {p.walled ? <EyeOff className="size-3" /> : null}
                {p.access}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const ACTIVITY: { time: string; who: ReactNode; what: ReactNode }[] = [
  { time: "8:30 AM", who: <Face initials="DH" tint="navy" className="size-7! text-[10px]!" />, what: "Dana signed in with a password and an emailed code" },
  { time: "9:12 AM", who: <Face initials="DH" tint="navy" className="size-7! text-[10px]!" />, what: "Dana walled Theo Brandt off from this matter" },
  {
    time: "9:41 AM",
    who: <SpectorMark size={28} />,
    what: (
      <>
        Spector drafted the engagement letter <span className="rounded-full bg-warn-soft px-2 py-px text-[11px] font-medium whitespace-nowrap text-warn">Held for approval</span>
      </>
    ),
  },
  { time: "9:58 AM", who: <Face initials="DH" tint="navy" className="size-7! text-[10px]!" />, what: "Dana approved the letter and sent it to Jordan Ellis" },
  { time: "4:12 PM", who: <Face initials="JE" tint="blue" className="size-7! text-[10px]!" />, what: "Jordan signed the letter in the client portal" },
];

function Activity() {
  return (
    <div className="absolute inset-x-4 top-5 sm:inset-x-6">
      <p className="flex items-center justify-between px-1 text-[13px] font-semibold">
        Activity <span className="rounded-full bg-paper px-2.5 py-0.5 text-[11.5px] font-medium text-ink-2 ring-1 ring-line ring-inset">Dec 21</span>
      </p>
      <ol className="relative mt-3 flex flex-col gap-2 before:absolute before:top-4 before:bottom-4 before:left-[25px] before:w-px before:bg-[#d3dcec]">
        {ACTIVITY.map((a) => (
          <li key={a.time} className="relative flex min-h-[44px] items-center gap-3 rounded-xl bg-paper py-1.5 pr-3 pl-[11px] text-[12.5px] leading-[1.4] shadow-[0_0_0_1px_rgb(16_34_54/0.04),0_1px_2px_rgb(16_34_54/0.05)]">
            {a.who}
            <span className="min-w-0 flex-1">{a.what}</span>
            <span className="shrink-0 text-[11px] text-muted max-sm:hidden">{a.time}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const CARDS: { title: string; body: string; alt: string; Icon: LucideIcon; picture: ReactNode }[] = [
  {
    title: "Ethical walls in the database itself",
    body: "A walled colleague gets nothing back: not in search, not in chat, not in a report.",
    alt: "Who can see a matter: three people have access and Theo Brandt is walled off.",
    Icon: EyeOff,
    picture: <Access />,
  },
  {
    title: "A record of who did what",
    body: "Owners and admins can read every change and every sign-in at the firm, Spector’s own work included.",
    alt: "A day of activity on a matter, from signing in to the client’s signature.",
    Icon: BookOpenText,
    picture: <Activity />,
  },
];

const RULES: [LucideIcon, string, string][] = [
  [Send, "Nothing leaves without a person", "Emails, filings and agreements wait for someone to approve them."],
  [BookOpenText, "Every statement has a source", "Open the page and passage behind what Spector writes."],
  [KeyRound, "A second step to sign in", "A password, then a code sent to your email."],
];

export function SecuritySection() {
  return (
    <section id="security" aria-labelledby="security-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          id="security-title"
          label="Security"
          title={
            <>
              Built for work <Soft>you can&rsquo;t talk about.</Soft>
            </>
          }
        >
          The rules a firm needs are part of Spector itself, not left to a policy document and everyone&rsquo;s memory.
        </SectionHead>
        <ul className="mt-10 grid grid-cols-1 gap-4 md:mt-12 lg:grid-cols-2">
          {CARDS.map((c) => (
            <li key={c.title} className="site-card min-w-0 rounded-[22px] p-[9px]">
              <div role="img" aria-label={c.alt} className="site-well relative h-[330px] overflow-hidden rounded-[14px] text-ink">
                {c.picture}
              </div>
              <div className="px-3.5 pt-5 pb-5 md:px-4">
                <h3 className="flex items-center gap-3 text-[18px] font-medium tracking-[-0.025em] text-ink">
                  <IconTile className="size-8! rounded-[10px]!">
                    <c.Icon strokeWidth={1.75} />
                  </IconTile>
                  {c.title}
                </h3>
                <p className="mt-2.5 max-w-[54ch] text-[15px] leading-[1.55] text-ink-2">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
        <ul className="site-card mt-4 grid rounded-[22px] md:grid-cols-3">
          {RULES.map(([Icon, title, body]) => (
            <li key={title} className="flex gap-3.5 border-line p-5 not-first:border-t md:p-6 md:not-first:border-t-0 md:not-first:border-l">
              <IconTile className="size-8! rounded-[10px]!">
                <Icon strokeWidth={1.75} />
              </IconTile>
              <div>
                <h3 className="text-[15.5px] font-medium tracking-[-0.015em] text-ink">{title}</h3>
                <p className="mt-1 text-[14px] leading-[1.5] text-ink-2">{body}</p>
              </div>
            </li>
          ))}
        </ul>
        <SampleNote>A sample firm. The people in it are fictional.</SampleNote>
      </Shell>
    </section>
  );
}
