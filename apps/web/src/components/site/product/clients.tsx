import { clsx } from "clsx";
import { CalendarDays, CircleCheck, FileText, FileSignature, Mail, Phone, Receipt } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { Face } from "../frame";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import { ConflictCheck, Gate } from "./clients-parts";
import type { PageQuestion } from "./pages";
import { ScenePicture } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";

const QUESTIONS: PageQuestion[] = [
  {
    q: "What does the conflict check search?",
    a: "Clients, former clients, leads that went nowhere, and every party on every matter: opposing parties, their counsel, witnesses and related companies. It ignores accents and capitals, and it still finds records that were deleted.",
  },
  {
    q: "Does Spector decide whether there's a conflict?",
    a: "No. It shows you who it found and what they are to the firm. A lawyer reviews the names and clears the matter, and the search stays on record.",
  },
  {
    q: "Can I bring my existing clients in?",
    a: "Yes, from a CSV or Excel file. You match the columns, see a trial run that catches duplicates before anything is saved, and can undo the whole import.",
  },
  {
    q: "Can new clients come in from my website?",
    a: "Yes. An intake form's answers become a lead with the conflict search already run, and people can request a consultation from your free lawyer profile.",
  },
  {
    q: "Can I keep a colleague away from a client?",
    a: "Yes. An ethical wall hides the matter from them everywhere: lists, search, chat and reports. It's enforced in the database, not by the screen.",
  },
];

/* Tied to the picture: the frame holds the photograph and the notes at the same proportions, so a note stays on what it
 * names at any width (product.css .door). */
function Note({ className, icon, children }: { className: string; icon: ReactNode; children: ReactNode }) {
  return (
    <span className={clsx("absolute flex items-center gap-2 rounded-md bg-white py-2 pr-3.5 pl-2.5 text-[14px] font-medium whitespace-nowrap text-[#0f2036] shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_14px_30px_-12px_rgb(4_24_100/0.6)]", className)}>
      {icon}
      {children}
    </span>
  );
}

function Hero() {
  const ok = <CircleCheck className="size-4.5 text-ok-mark" aria-hidden="true" />;
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <div className="scene scene-clients" aria-hidden="true">
        <div className="door">
          <ScenePicture name="clients" priority sizes="(max-width: 1023px) 1160px, 100vw" />
          <Note className="door-left" icon={ok}>
            Conflicts cleared
          </Note>
          <Note className="door-right" icon={ok}>
            Engagement signed
          </Note>
          <Note className="door-person" icon={<Face initials="JE" tint="blue" className="size-6! text-[9.5px]!" />}>
            Jordan Ellis, new client
          </Note>
        </div>
      </div>
      <Shell className="door-room pt-32 md:pt-44">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[11ch]")}>
            Client intake that checks conflicts <Turn>first</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[30rem] lg:max-w-[23rem] xl:max-w-[30rem]")}>Know who&rsquo;s at the door, and who they&rsquo;re up against, before you let the matter in. Then keep everything about them in one place.</p>
          <HeroActions className="mt-8" start="Add your first client" sample="Open sample clients" sampleHref="/try/clients" />
        </div>
      </Shell>
    </section>
  );
}

const HISTORY: { when: string; icon: ReactNode; what: string; more: string }[] = [
  { when: "Nov 30", icon: <Mail />, what: "Asked for a consultation", more: "From Dana’s profile. No conflicts found." },
  { when: "Dec 1", icon: <Phone />, what: "Call with Dana, 24 minutes", more: "Rent up 40 percent, no notice before entry." },
  { when: "Dec 2", icon: <FileSignature />, what: "Engagement letter signed", more: "The matter opened the same afternoon." },
  { when: "Dec 9", icon: <Receipt />, what: "Invoice sent, $1,840", more: "4.6 hours, with each entry on it." },
  { when: "Dec 18", icon: <FileText />, what: "Reply brief, draft 3", more: "Priya and Dana are both in it." },
  { when: "Jan 12", icon: <CalendarDays />, what: "Hearing, 9:30 AM", more: "On both lawyers’ calendars." },
];

function OneRecord() {
  return (
    <section aria-labelledby="record-title" className={SECTION_Y}>
      <Shell>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <h2 id="record-title" className={H2}>
              Pick up the phone <Soft>already knowing.</Soft>
            </h2>
            <p className={clsx(LEDE, "mt-5 max-w-[42ch]")}>Every call, letter, invoice and hearing lands on the client&rsquo;s own page. Whoever answers can see what was said last, and what&rsquo;s next.</p>
            <div className="mt-9 flex items-center gap-4">
              <Face initials="JE" tint="blue" className="size-14! text-[17px]!" />
              <p>
                <b className="block text-[21px] font-medium tracking-[-0.025em] text-ink">Jordan Ellis</b>
                <span className="text-[15px] text-ink-2">Client since December 2</span>
              </p>
            </div>
            <dl className="mt-6 grid max-w-[380px] grid-cols-[110px_minmax(0,1fr)] gap-y-2.5 text-[15.5px]">
              <dt className="text-muted">Matter</dt>
              <dd className="text-ink">Ellis lease dispute</dd>
              <dt className="text-muted">Against</dt>
              <dd className="text-ink">Harbor Point Properties</dd>
              <dt className="text-muted">Lawyers</dt>
              <dd className="text-ink">Dana Hale, Priya Shah</dd>
              <dt className="text-muted">Walled off</dt>
              <dd className="text-ink">Theo Brandt</dd>
            </dl>
          </div>
          <ol>
            {HISTORY.map((h, i) => (
              <li key={h.when} className="relative grid grid-cols-[62px_minmax(0,1fr)] gap-x-5 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-x-8">
                <span className={clsx("pt-0.5 text-right text-[16px] font-medium tracking-[-0.01em] sm:text-[19px]", i === HISTORY.length - 1 ? "text-cta-ink" : "text-muted")}>{h.when}</span>
                <span className={clsx("relative border-l-2 pl-8", i === HISTORY.length - 1 ? "border-transparent" : "border-[#cbd8f3] pb-10")}>
                  <span aria-hidden="true" className="absolute top-0 -left-[17px] grid size-8 place-items-center rounded-md bg-[#dfe8ff] text-cta-ink ring-4 ring-[#f4f7fb] [&_svg]:size-4">
                    {h.icon}
                  </span>
                  <span className="block text-[21px] leading-[1.35] font-medium tracking-[-0.025em] text-ink sm:text-[24px]">{h.what}</span>
                  <span className="mt-1 block text-[16px] text-ink-2">{h.more}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <SampleNote>A sample client. Everyone here is fictional.</SampleNote>
      </Shell>
    </section>
  );
}

const SHEET: [string, string, string, string][] = [
  ["Whitcomb, Ruth", "ruth@whitcomb.example", "Client", "New"],
  ["Marlowe Shipping", "ops@marlowe.example", "Client", "Already here"],
  ["Peña, José", "jose@pena.example", "Former", "New"],
  ["Okafor, Ada", "ada@okafor.example", "Client", "New"],
];

function BringThemIn() {
  return (
    <section aria-labelledby="import-title" className={SECTION_Y}>
      <Shell>
        <h2 id="import-title" className={clsx(H2, "max-w-[17ch]")}>
          Your old spreadsheet, <Soft>one last time.</Soft>
        </h2>
        <div className="mt-10 overflow-x-auto rounded-md bg-white shadow-[0_0_0_1px_rgb(16_34_54/0.09),0_24px_50px_-34px_rgb(24_48_120/0.5)]" tabIndex={0} role="region" aria-label="A trial import">
          <table className="w-full min-w-[720px] border-collapse text-left text-[15.5px]">
            <thead>
              <tr className="bg-[#eef3ff] text-[14px] text-cta-ink">
                {["Name", "Email", "Status", "What will happen"].map((h, i) => (
                  <th key={h} scope="col" className={clsx("border-b border-line-strong px-5 py-3 font-medium", i > 0 && "border-l")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SHEET.map((r) => (
                <tr key={r[0]} className={r[3] === "New" ? "" : "bg-[#fffaf0]"}>
                  {r.map((c, i) => (
                    <td key={i} className={clsx("border-b border-line-strong px-5 py-3.5", i > 0 && "border-l", i === 3 ? clsx("font-medium", c === "New" ? "text-ok" : "text-warn") : "text-ink")}>
                      {i === 3 ? (c === "New" ? "Added" : "Matches a client you have") : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={clsx(LEDE, "mt-6 max-w-[64ch]")}>Match the columns once and see a trial run before anything is saved. Duplicates are caught, not doubled, and the whole import can be undone.</p>
      </Shell>
    </section>
  );
}

function Request() {
  return (
    <div className="px-7 pt-9 sm:px-12 sm:pt-14">
      <p className="text-[14px] text-muted">New request, 2 minutes ago</p>
      <div className="mt-4 flex items-center gap-4">
        <Face initials="MC" tint="navy" className="size-12! text-[15px]!" />
        <p>
          <b className="block text-[20px] font-medium tracking-[-0.025em] text-ink">Maya Chen</b>
          <span className="text-[15px] text-ink-2">Changing a custody schedule</span>
        </p>
      </div>
      <p className="mt-6 border-l-2 border-[#cbd8f3] pl-4 font-serif text-[17px] leading-[1.6] text-ink">&ldquo;I&rsquo;m moving in March and we need to work out the school week.&rdquo;</p>
      <p className="mt-6 flex items-center gap-2 text-[15.5px] font-medium text-ok">
        <CircleCheck className="size-5 text-ok-mark" aria-hidden="true" /> No conflicts found
      </p>
    </div>
  );
}

export function ClientsPage() {
  return (
    <ProductPage slug="clients" questions={QUESTIONS} hero={<Hero />}>
      <ConflictCheck />
      <Gate />
      <OneRecord />
      <BringThemIn />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>let them in.</Soft>
          </>
        }
        lead="What’s searched, who decides, and how your list gets here."
        prompt={{ title: "Someone waiting?", body: "Check them now, free", href: "/sign-up", action: "Add your first client" }}
      />
      <MoreOfSpector current="clients" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Someone is <Soft>at the door.</Soft>
          </>
        }
        lead="Add your next client and see what the conflict check finds."
        note="Free to start, no card needed. The people shown are samples."
        picture={<Request />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          Add your first client
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
