import { clsx } from "clsx";
import { CircleCheck, Lock } from "lucide-react";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import { SignIt } from "./agreements-sign";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Are electronic signatures valid on an engagement letter?",
    a: "Generally, yes. The federal ESIGN Act and state laws based on the Uniform Electronic Transactions Act give an electronic signature the same effect as one on paper when the signer means to sign and agrees to do it electronically. Some documents are excluded, and your state's ethics rules on fee agreements still apply.",
  },
  {
    q: "Does my client need an account?",
    a: "No. They open a link, read the letter and sign it in their browser, on a phone or a computer. You can add an access code that you give them yourself.",
  },
  {
    q: "Can I sign before my client does?",
    a: "Yes. You choose the order: you first, your client first, or everyone at once. The next person gets their link when it's their turn.",
  },
  {
    q: "Can a paralegal send an agreement?",
    a: "They can prepare it and ask a lawyer to approve it. Only lawyers can send. If the text changes after it's approved, Spector asks for approval again.",
  },
  {
    q: "What happens after everyone signs?",
    a: "The signed copy is filed under the client and the matter, with its certificate. You can download or print it, and people you copied get their own link to it.",
  },
];

function Phone() {
  return (
    <div role="img" aria-label="An engagement letter being signed on a phone" className="mx-auto w-[312px] rounded-[46px] bg-[#0c1526] p-[9px] shadow-[0_50px_90px_-30px_rgb(4_24_100/0.75),0_0_0_1px_rgb(255_255_255/0.18)] sm:w-[336px]">
      <div className="overflow-hidden rounded-[38px] bg-white text-[#0f2036]">
        <div className="flex h-12 items-center justify-center gap-1.5 bg-[#f3f6fb] pt-1 text-[12px] text-[#46566c]">
          <Lock className="size-3" /> Hale &amp; Ortiz
        </div>
        <div className="px-6 pt-6 pb-5">
          <p className="font-serif text-[20px] font-semibold tracking-[-0.02em]">Engagement letter</p>
          <p className="mt-4 font-serif text-[14px] leading-[1.7]">Dear Jordan Ellis,</p>
          <p className="mt-2.5 font-serif text-[14px] leading-[1.7]">
            Thank you for asking us to help. Hale &amp; Ortiz will represent you in the dispute with Harbor Point Properties over the lease at 14 Quay Street.
          </p>
          <p className="mt-2.5 font-serif text-[14px] leading-[1.7]">The advance fee is $4,500. It&rsquo;s held in trust until it&rsquo;s earned.</p>
          <div className="mt-6 flex h-[60px] items-end border-b border-[#0f2036]/40">
            <span className="font-signature-formal text-[34px] leading-[1.2] text-[#14284a]">Dana Hale</span>
          </div>
          <p className="mt-1.5 text-[11.5px] text-[#5f6c80]">Dana Hale, for the firm</p>
          <div className="mt-4 flex h-[64px] items-end border-b-2 border-[#2457f5] bg-[#eef3ff] px-1">
            <span className="ink-on font-signature text-[38px] leading-[1.2] text-[#14284a] [animation-delay:0.5s]">Jordan Ellis</span>
          </div>
          <p className="mt-1.5 text-[11.5px] text-[#5f6c80]">Jordan Ellis, client</p>
          <span className="mt-5 grid h-12 place-items-center rounded-md bg-[#2457f5] text-[15px] font-medium text-white">Finish signing</span>
        </div>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white pb-16">
      <HeroScene name="agreements" />
      <Shell className="grid gap-14 pt-[230px] sm:pt-[290px] lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-10 lg:pt-[232px]">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)] lg:pt-[172px]">
          <h1 id="page-title" className={clsx(H1, "max-w-[12ch]")}>
            Engagement letters, <Turn>signed</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[33rem]")}>
            E-signatures built for law firms. Your client reads the letter and signs it on their phone, and you keep proof of who signed, when, and exactly what.
          </p>
          <HeroActions className="mt-8" start="Send your first letter" sample="Open sample agreements" sampleHref="/try/agreements" />
        </div>
        <Phone />
      </Shell>
      <Shell>
        <SampleNote>A sample letter. The firm and the client are fictional.</SampleNote>
      </Shell>
    </section>
  );
}

/* The letter's day. A real order of events, so it's drawn as one line. */
const DAY: { at: string; what: string; more: string }[] = [
  { at: "9:41", what: "Priya drafts it", more: "From the firm’s own template, with the client’s details filled in from the matter." },
  { at: "9:52", what: "Dana approves it", more: "Nothing goes out until a lawyer has said yes. A change after that asks again." },
  { at: "9:58", what: "Dana signs first", more: "Or last, or at the same time. You set the order." },
  { at: "3:40", what: "Jordan opens it", more: "On a phone, from a link. Add an access code if the letter is sensitive." },
  { at: "4:12", what: "Jordan signs", more: "The signed copy files itself under the client and the matter." },
];

function LetterDay() {
  return (
    <section aria-labelledby="day-title" className={SECTION_Y}>
      <Shell>
        <h2 id="day-title" className={clsx(H2, "max-w-[18ch]")}>
          Drafted at 9:41. <Soft>Signed by 4:12.</Soft>
        </h2>
        <ol className="mt-10 grid gap-x-7 md:mt-14 lg:grid-cols-5">
          {DAY.map((d, i) => (
            <li key={d.at} className="relative pb-8 pl-8 lg:pt-9 lg:pb-0 lg:pl-0">
              <span aria-hidden="true" className={clsx("absolute bg-[#b9c9ee] max-lg:top-2 max-lg:bottom-0 max-lg:left-[6px] max-lg:w-0.5 lg:top-[6px] lg:right-[-28px] lg:left-0 lg:h-0.5", i === DAY.length - 1 && "hidden")} />
              <span aria-hidden="true" className={clsx("absolute top-[7px] left-0 size-3.5 rounded-[4px] lg:top-0", i === DAY.length - 1 ? "bg-ok-mark" : "bg-cta")} />
              <p className="text-[34px] leading-none font-medium tracking-[-0.045em] text-ink tabular-nums">{d.at}</p>
              <h3 className="mt-3 text-[17px] font-medium tracking-[-0.015em] text-ink">{d.what}</h3>
              <p className="mt-1.5 max-w-[34ch] text-[15px] leading-[1.55] text-ink-2">{d.more}</p>
            </li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}

const LINK = "underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta";

function PaperOnly() {
  return (
    <section aria-labelledby="paper-title" className={SECTION_Y}>
      <Shell className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-20">
        <div>
          <h2 id="paper-title" className={clsx(H2, "max-w-[13ch]")}>
            Some things <Soft>still need paper.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[46ch]")}>
            The{" "}
            <a href="https://www.law.cornell.edu/uscode/text/15/7001" className={LINK}>
              ESIGN Act
            </a>{" "}
            makes most electronic signatures as good as ink. It also{" "}
            <a href="https://www.law.cornell.edu/uscode/text/15/7003" className={LINK}>
              leaves some documents out
            </a>
            . When a draft reads like one of them, Spector tells you before you send it, and you decide.
          </p>
        </div>
        <ul className="border-t border-line-strong font-serif text-[21px] leading-[1.4] tracking-[-0.01em] text-ink sm:text-[25px]">
          {["Wills, codicils and testamentary trusts", "Adoption, divorce and other family law matters", "Court orders, notices and official court documents", "Notices of foreclosure, eviction or default on a home", "Notices cancelling health or life insurance"].map((x) => (
            <li key={x} className="border-b border-line-strong py-4">
              {x}
            </li>
          ))}
        </ul>
      </Shell>
    </section>
  );
}

function SignedCopy() {
  return (
    <div className="px-7 pt-9 sm:px-12 sm:pt-12">
      <p className="flex items-center gap-2 text-[14px] font-medium text-ok">
        <CircleCheck className="size-4.5 text-ok-mark" aria-hidden="true" /> Everyone has signed
      </p>
      <p className="mt-5 font-serif text-[23px] font-semibold tracking-[-0.02em] text-ink">Engagement letter</p>
      <p className="mt-1 text-[14px] text-muted">Filed under Jordan Ellis, Ellis lease dispute</p>
      <p className="mt-6 font-serif text-[15px] leading-[1.75] text-ink">Hale &amp; Ortiz will represent you in the dispute with Harbor Point Properties over the lease at 14 Quay Street.</p>
      <div className="mt-8 grid grid-cols-2 gap-8">
        <p className="font-signature-formal border-b border-ink/40 text-[23px] sm:text-[32px] leading-[1.5] whitespace-nowrap text-[#14284a]">Dana Hale</p>
        <p className="font-signature border-b border-ink/40 text-[23px] sm:text-[32px] leading-[1.5] whitespace-nowrap text-[#14284a]">Jordan Ellis</p>
      </div>
    </div>
  );
}

export function AgreementsPage() {
  return (
    <ProductPage slug="agreements" questions={QUESTIONS} hero={<Hero />}>
      <SignIt />
      <LetterDay />
      <PaperOnly />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>send one.</Soft>
          </>
        }
        lead="How it holds up, who can send, and what your client sees."
        prompt={{ title: "Have a client waiting?", body: "Start from a template, free", href: "/sign-up", action: "Send your first letter" }}
      />
      <MoreOfSpector current="agreements" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Send it today. <Soft>Get it back signed.</Soft>
          </>
        }
        lead="Start from Spector’s engagement letter or write your own. Your client needs only the link."
        note="Free to start, no card needed. The letter shown is a sample."
        picture={<SignedCopy />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          Send your first letter
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
