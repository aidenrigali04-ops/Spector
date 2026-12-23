import { CircleAlert, CircleCheck } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { FactStrip } from "./fact-strip";
import { LAWYER_PROFILE, ProfileHeader, INTERN_PROFILE } from "@/components/site/profile-page";
import type { SignUpIntent } from "@/lib/sign-up-intent";
import "./auth.css";

/*
 * The pictures beside the auth forms (S2). Plain markup with no script, so the form never waits for them; they are hidden
 * below 1024px, where the form has the screen to itself. Decoration to a screen reader. The people in them are fictional and each
 * picture says it is an example; the three citations are real, and so is the wrong page number.
 */

const after = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

const CITES = [
  { name: "Marbury v. Madison", rest: "5 U.S. 137 (1803)", note: "Found, and the page matches", ok: true },
  { name: "Miranda v. Arizona", rest: "384 U.S. 463 (1966)", note: "The case starts at page 436, not 463", ok: false },
  { name: "Brown v. Board of Education", rest: "347 U.S. 483 (1954)", note: "Found, and the page matches", ok: true },
];

/** Creating an account: a brief being checked, and the one citation that doesn't hold up. */
export function CheckVisual() {
  return (
    <Blue>
      <div className="flex w-full max-w-[34rem] flex-col gap-6">
        <div className="relative overflow-hidden rounded-2xl bg-white p-8">
          <p className="text-[13px] text-muted">Example: a reply brief, page 4</p>
          <p className="mt-3 font-serif text-[18px] leading-[1.6] text-ink">
            Statements taken without a warning are inadmissible. The rule is settled, and this Court has the authority to apply it here.
          </p>
          <ul className="mt-5 flex flex-col gap-2">
            {CITES.map((c, i) => (
              <li key={c.name} className={`auth-settle flex items-start gap-3 rounded-[10px] px-4 py-3 ${c.ok ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger"}`} style={after(1300 + i * 700)}>
                {c.ok ? <CircleCheck className="mt-0.5 size-[18px] shrink-0" /> : <CircleAlert className="mt-0.5 size-[18px] shrink-0" />}
                <span className="min-w-0">
                  <span className="block font-serif text-[17px] leading-snug text-ink">
                    <em>{c.name}</em>, {c.rest}
                  </span>
                  <span className="block text-[14px]">{c.note}</span>
                </span>
              </li>
            ))}
          </ul>
          <span className="auth-scan absolute inset-x-0 top-0 h-0.5 bg-cta" />
        </div>
        <p className="auth-arrive text-[24px] leading-tight font-medium tracking-[-0.02em] text-balance text-white" style={after(3500)}>
          Two hold up. One would have been found by opposing counsel.
        </p>
      </div>
    </Blue>
  );
}

const DAY = [
  { title: "Maya Chen asked for a consultation", line: "Changing a custody schedule", when: "7:19 PM" },
  { title: "Ellis lease letter signed", line: "By Jordan Ellis", when: "8:02 PM" },
  { title: "Hearing moved to 10:00", line: "The calendar is updated", when: "8:40 AM" },
];

/** Coming back: what a morning in Spector looks like. */
export function DayVisual() {
  return (
    <Sky>
      <div className="w-full max-w-[27rem] self-start">
        <p className="text-[40px] leading-[1.06] font-semibold tracking-[-0.03em] text-balance text-white">Pick up where you left off</p>
        <p className="mt-3 text-[15px] text-white">An example morning</p>
        <ul className="mt-6 flex flex-col gap-2.5">
          {DAY.map((d, i) => (
            <li key={d.title} className="auth-arrive flex items-baseline justify-between gap-4 rounded-xl bg-white px-[18px] py-4" style={after(500 + i * 650)}>
              <span className="min-w-0">
                <span className="block text-[16px] font-medium text-ink">{d.title}</span>
                <span className="block text-[14px] text-ink-2">{d.line}</span>
              </span>
              <span className="shrink-0 text-[13px] text-muted tabular-nums">{d.when}</span>
            </li>
          ))}
        </ul>
      </div>
    </Sky>
  );
}

/** Claiming a page: the page coming together, a lawyer's or a law student's. */
export function PageVisual({ student }: { student: boolean }) {
  const person = student ? INTERN_PROFILE : LAWYER_PROFILE;
  return (
    <Sky>
      <div className="w-full max-w-[35rem] self-center overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-24px_rgb(8_26_90/0.55)]">
        <p className="border-b border-line px-6 py-3 text-[13px] text-muted">{student ? "Example: an intern profile" : "Example: a lawyer's page"}</p>
        <div className="flex flex-col gap-6 p-7">
          <div className="auth-arrive" style={after(400)}>
            <ProfileHeader person={person} />
          </div>
          <div className="auth-arrive" style={after(1200)}>
            <FactStrip
              facts={
                student
                  ? [
                      ["Looking for", "Summer 2027"],
                      ["Interests", "Family law"],
                      ["Speaks", "Spanish"],
                    ]
                  : [
                      ["First consultation", "Free, 30 minutes"],
                      ["Charges", "Hourly, flat fee"],
                      ["Meets", "In person, video"],
                    ]
              }
            />
          </div>
          <p className="auth-arrive rounded-md bg-cta py-3 text-center text-[15px] font-medium text-cta-fg" style={after(2000)}>
            {person.request.title}
          </p>
        </div>
      </div>
    </Sky>
  );
}

/** Sign-up's picture follows what the person came for. */
export function SignUpVisual({ intent }: { intent: SignUpIntent }) {
  return intent ? <PageVisual student={intent === "intern"} /> : <CheckVisual />;
}

function Blue({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center rounded-[20px] bg-cta px-8 py-10 xl:px-14">{children}</div>;
}

/** The hero's sky and courthouse, the building low on the right so the words sit on open sky. */
function Sky({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex h-full justify-center overflow-hidden rounded-[20px] bg-[#0b4fd6] px-8 py-12 xl:px-14">
      <picture>
        <source type="image/avif" srcSet="/site/sky-1280.avif" />
        <img src="/site/sky-1280.webp" alt="" width={1280} height={720} loading="lazy" decoding="async" className="absolute inset-0 -z-10 size-full object-cover object-right" />
      </picture>
      {children}
    </div>
  );
}
