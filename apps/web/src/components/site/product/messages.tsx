import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { Cup } from "./cup";
import { MatterLines } from "./matter-lines";
import { OnTheLine } from "./on-the-line";
import type { PageQuestion } from "./pages";
import { H1, HERO_LEDE, MoreOfSpector, ProductPage, Turn } from "./shell";
import { TakeBack } from "./take-back";
import "./messages.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can clients see our messages?",
    a: "No. Messages is for the people at your firm. Clients don’t have an account in it, and nothing you write there is sent to them.",
  },
  {
    q: "Who can read a matter’s channel?",
    a: "Whoever can open the matter. For a colleague who is walled off from it, the channel isn’t there: not in the list, not in search, and with no sign that something is missing.",
  },
  {
    q: "Can I write to one person?",
    a: "Yes. Write to a colleague directly, or to a group of up to nine people. Only the people in it can read it.",
  },
  {
    q: "What happens to a channel when the matter closes?",
    a: "It stays with the matter, to be read but not written in. Reopen the matter and the channel opens too.",
  },
  {
    q: "What if somebody deletes a message?",
    a: "A line stays in its place and says a message was deleted. You can delete your own, and an owner or admin can delete anyone’s. The firm keeps what it said for as long as it keeps its messages.",
  },
  {
    q: "How long are messages kept?",
    a: "For good, unless your firm sets a limit. An owner or admin can choose one, from 30 days to 10 years, for matters’ channels, the firm’s other channels and direct messages, each on its own. While a matter is on legal hold, nothing in its channel can be deleted.",
  },
  {
    q: "Can office chat come up in a lawsuit?",
    a: "Yes. The other side can ask for chat the way they ask for email, so write as if a judge may read it. Your firm can show what was said, when, and what was changed later. An owner or admin can put the matter on legal hold, and export its channel with the files in it.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="cloud-hero">
      <Clouds name="pricing" className="cloud-sky" />
      <Clouds name="pricing-front" className="cloud-bank" />
      <OnTheLine>
        <h1 id="page-title" className={H1}>
          Law firm chat with a private <Turn>line</Turn> for every case
        </h1>
        <p className={clsx(HERO_LEDE, "mt-5 max-w-[27rem]")}>Every client and matter gets its own channel, open only to the people working on it.</p>
      </OnTheLine>
    </section>
  );
}

function OneEach() {
  return (
    <section aria-labelledby="pair-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="pair-title" className={H2}>
            <span className="block">Open a matter.</span> <Soft>Its channel opens too.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Nobody sets one up, names it or forgets to. Rename the matter and the channel follows. Close it and the channel stays, to be read. Try it on these.</p>
        </div>
        <MatterLines />
      </Shell>
    </section>
  );
}

function OnTheRecord() {
  return (
    <section aria-labelledby="back-title" className={SECTION_Y}>
      <Shell>
        <div className="back-panel">
          <div className="back-words">
            <h2 id="back-title">
              <span>Take it back.</span> It still happened.
            </h2>
            <p>Fix a message whenever you like, or take it down. The channel shows that it changed, and your firm keeps what it said before.</p>
          </div>
          <TakeBack />
        </div>
      </Shell>
    </section>
  );
}

/** Where a string hangs from the top of the closing picture, how long it is, and whose cup is on it. */
const HUNG: { x: number; y: number; size: number; tip: number; name: string }[] = [
  { x: 122, y: 112, size: 0.58, tip: 84, name: "Ellis" },
  { x: 242, y: 210, size: 0.72, tip: 97, name: "Chen" },
  { x: 386, y: 78, size: 0.9, tip: 88, name: "" },
  { x: 518, y: 184, size: 0.6, tip: 94, name: "Marsh" },
];

function Hung() {
  return (
    <div aria-hidden="true" className="hung">
      <svg viewBox="0 0 640 480" preserveAspectRatio="xMidYMin slice">
        {HUNG.map(({ x, y, size, tip, name }) => (
          <g
            key={x}
            className="hung-one"
            style={{ transformOrigin: `${x}px -40px` }}
          >
            <path d={`M${x} -40V${y}`} stroke="#f4f8ff" strokeWidth="3.2" />
            <path d={`M${x} -40V${y}`} stroke="#5f86e6" strokeOpacity=".6" strokeWidth="3.2" strokeDasharray="1.5 4.5" />
            <g transform={`translate(${x} ${y}) rotate(${tip}) scale(${size})`}>
              <Cup name={name} />
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function MessagesPage() {
  return (
    <ProductPage slug="messages" questions={QUESTIONS} hero={<Hero />}>
      <OneEach />
      <OnTheRecord />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>put it in writing.</Soft>
          </>
        }
        lead="Who can read it, what’s kept, and what a client never sees."
        prompt={{ title: "Opening a matter today?", body: "Its channel comes with it", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="messages" />
      <ClosingCard
        titleId="closing-title"
        title={
          <>
            One’s waiting <Soft>for your next case.</Soft>
          </>
        }
        lead="Open a matter in your trial and its channel is there. Add the people who work on it, and say the first thing."
        note={`${TRIAL_NOTE} The cases shown are samples.`}
        picture={<Hung />}
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
