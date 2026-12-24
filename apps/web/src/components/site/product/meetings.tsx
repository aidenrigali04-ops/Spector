import { clsx } from "clsx";
import { Check } from "lucide-react";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { ConsentCall } from "./consent-call";
import { MeetingNote } from "./meeting-note";
import { MeetingPad } from "./meeting-pad";
import type { PageQuestion } from "./pages";
import { H1, HERO_LEDE, MoreOfSpector, ProductPage, Turn } from "./shell";
import "./meetings.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Does Spector record or transcribe meetings?",
    a: "Not yet. You write the notes, and you choose which words become a task. If you record a call with something else, Spector keeps each person’s consent and its time beside the notes.",
  },
  {
    q: "Who at my firm can read my notes?",
    a: "Anyone who can open the meeting, and that follows the matter. A colleague who is walled off from the matter can’t open its meetings either. The private block under your notes is yours alone.",
  },
  {
    q: "Are meeting notes privileged?",
    a: "That depends on what’s in them and why you wrote them, and a court decides it, not a label. Spector marks shared notes privileged and confidential, so nobody at your firm takes them for something to hand over.",
  },
  {
    q: "Who does a client’s promise belong to?",
    a: "Someone at your firm. Mark it as the client’s promise and pick who will ask about it. It goes on that person’s calendar, so it doesn’t wait for the client to remember.",
  },
  {
    q: "Can I take notes on a call nobody scheduled?",
    a: "Yes. Start a quick note when the phone rings, and file it under the matter when you hang up.",
  },
  {
    q: "What happens when a meeting moves?",
    a: "The notes move with it. A meeting has one page, whether you open it from your calendar, from the matter or from Meetings.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="cloud-hero">
      <Clouds name="pricing" className="cloud-sky" />
      <Clouds name="pricing-front" className="cloud-bank" />
      <MeetingPad>
        <h1 id="page-title" className={H1}>
          Meeting notes that hold people to their <Turn>word</Turn>
        </h1>
        <p className={clsx(HERO_LEDE, "mt-5 max-w-[27rem]")}>Take notes the way you do now. Select what somebody promised, and it becomes a task with an owner and a due date.</p>
      </MeetingPad>
    </section>
  );
}

function ThePage() {
  return (
    <section aria-labelledby="note-title" className={clsx("note-part", SECTION_Y)}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="note-title" className={clsx(H2, "max-w-[17ch]")}>
            Write what you really think. <Soft>Only you can read it.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Open a meeting from your calendar, choose its kind, and the headings are there before anyone says hello. Your notes are for everyone on the matter. The block under them is for you.</p>
        </div>
        <MeetingNote />
      </Shell>
    </section>
  );
}

function WhoAgreed() {
  return (
    <section aria-labelledby="yes-title" className={clsx("yes-part", SECTION_Y)}>
      <Shell>
        <ConsentCall titleId="yes-title" />
      </Shell>
    </section>
  );
}

const KEPT: { said: string; now: string; done?: true }[] = [
  { said: "Jordan finds the mail receipt", now: "Client’s promise. Dana asked, and it came Wednesday.", done: true },
  { said: "we check the postmark rule", now: "Priya, due today" },
  { said: "I ask them for the June ledger", now: "Dana, due Friday" },
  { said: "Theo picks up the video", now: "Theo, due Friday" },
  { said: "send Maya the hearing notice", now: "Priya, due Monday" },
];

function Kept() {
  return (
    <div className="kept">
      <p>Promised on your calls</p>
      <ul>
        {KEPT.map(({ said, now, done }) => (
          <li key={said} className={clsx(done && "is-done")}>
            <i aria-hidden="true">{done ? <Check /> : null}</i>
            <div>
              <b>{said}</b>
              <span>{now}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MeetingsPage() {
  return (
    <ProductPage slug="meetings" questions={QUESTIONS} hero={<Hero />}>
      <ThePage />
      <WhoAgreed />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>pick up the pen.</Soft>
          </>
        }
        lead="What it keeps, who can read it, and what it doesn’t do yet."
        prompt={{ title: "Have a call today?", body: "Take the notes here", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="meetings" />
      <ClosingCard
        titleId="closing-title"
        title={
          <>
            Who said they&rsquo;d <Soft>do what?</Soft>
          </>
        }
        lead="Open the next meeting on your calendar and write it down. Then mark what was promised, and by whom."
        note={`${TRIAL_NOTE} The promises shown are samples.`}
        picture={<Kept />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
