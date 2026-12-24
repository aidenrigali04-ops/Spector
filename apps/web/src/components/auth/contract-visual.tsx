import type { CSSProperties, ReactNode } from "react";
import { ContractStage } from "./contract-stage";
import "./contract.css";

/*
 * The picture beside every signing-in form (owner, 2026-12-23): a lease is read and two clauses are marked, the
 * amendment that fixes them is written, and both sides sign it. The words, and so every line break and every moment in
 * contract.css, are the same at any size: a page's type scales with its width. The parties are fictional.
 *
 * Each element is drawn finished, and contract.css only says how it gets there. So the picture is whole for someone who
 * turns motion off, and before any script runs.
 */

type Tone = "warn" | "danger" | "ok";

const step = (i: number) => ({ "--i": i }) as CSSProperties;
const NOTE = { warn: "text-warn before:bg-warn-mark", danger: "text-danger before:bg-danger-mark", ok: "text-ok before:bg-ok-mark" } as const;

export function ContractVisual() {
  return (
    <ContractStage>
      <Lease />
      <Amendment />
    </ContractStage>
  );
}

/** A page: a top line that says what it is and where the work on it stands, and the words under it. */
function Sheet({ kind, name, standing, under, children }: { kind: string; name: string; standing: ReactNode; under?: ReactNode; children: ReactNode }) {
  return (
    <div className={`contract-sheet ${kind} flex flex-col font-serif text-ink`}>
      <div className="mx-[2.9em] flex shrink-0 items-center justify-between border-b border-line pt-[1.9em] pb-[0.95em] font-sans">
        <span className="text-[0.8em] text-muted">{name}</span>
        <span className="grid justify-items-end text-[0.8em] font-medium text-muted [&>*]:[grid-area:1/1]">{standing}</span>
      </div>
      <div className="contract-body relative min-h-0 flex-1 overflow-hidden">
        <div className="contract-words px-[2.9em]">{children}</div>
        {under}
      </div>
    </div>
  );
}

/** The part of a clause that matters, marked as the reading passes it. */
function Mark({ tone, n, children }: { tone: Tone; n: number; children: ReactNode }) {
  return (
    <span className="contract-mark" data-tone={tone} style={step(n)}>
      {children}
    </span>
  );
}

/** What it means, in the space under the clause. */
function Note({ tone, n, children }: { tone: Tone; n: number; children: ReactNode }) {
  return (
    <span
      className={`contract-note mt-[0.5em] flex items-center gap-[0.65em] font-sans text-[0.84em] leading-[1.35] font-medium before:h-[1.15em] before:w-[0.2em] before:shrink-0 before:rounded-full ${NOTE[tone]}`}
      style={step(n)}
    >
      {children}
    </span>
  );
}

function Lease() {
  return (
    <Sheet
      kind="contract-lease"
      name="Commercial lease"
      standing={
        <>
          <span className="contract-before">Reading page 4 of 22</span>
          <span className="contract-after text-danger">2 clauses to fix</span>
        </>
      }
      under={<span className="contract-reader" />}
    >
      <div className="flex flex-col gap-[1.35em] pt-[1.7em] leading-[1.6]">
        <p>
          <b className="font-semibold">4. Renewal.</b> This Lease{" "}
          <Mark tone="warn" n={0}>
            renews automatically for successive three-year terms
          </Mark>{" "}
          unless Tenant gives written notice at least 180 days before the current term ends.
          <Note tone="warn" n={0}>
            Renews itself for three years. Notice is due 180 days before.
          </Note>
        </p>
        <p>
          <b className="font-semibold">5. Rent.</b> Tenant shall pay base rent of $4,200 on the first day of each month, without demand.
        </p>
        <p>
          <b className="font-semibold">6. Repairs.</b> Tenant shall repair and replace{" "}
          <Mark tone="danger" n={1}>
            the roof, the structure and all building systems
          </Mark>{" "}
          at Tenant&rsquo;s sole expense.
          <Note tone="danger" n={1}>
            Puts the roof and the structure on your client.
          </Note>
        </p>
        <p>
          <b className="font-semibold">7. Assignment.</b> Tenant may assign this Lease with Landlord&rsquo;s written consent, which{" "}
          <Mark tone="ok" n={2}>
            may not be unreasonably withheld
          </Mark>
          .
          <Note tone="ok" n={2}>
            Standard. Nothing to change.
          </Note>
        </p>
        <p>
          <b className="font-semibold">8. Insurance.</b> Tenant shall carry commercial general liability insurance of at least $1,000,000 for each occurrence and name Landlord as an additional insured.
        </p>
        <p>
          <b className="font-semibold">9. Entry.</b> Landlord may enter the Premises on 24 hours&rsquo; notice, except in an emergency.
        </p>
        <p>
          <b className="font-semibold">10. Notices.</b> Every notice under this Lease must be in writing and delivered by hand or by a national overnight courier.
        </p>
      </div>
    </Sheet>
  );
}

const DRAFT: { head?: string; words: string }[] = [
  { words: "Alder Street Partners LLC (Landlord) and Vale Bakery LLC (Tenant) amend their lease dated March 1, 2024, as follows." },
  { head: "1. Renewal.", words: "Section 4 is replaced with this: The Lease renews only if Tenant asks for it in writing at least 60 days before the term ends." },
  { head: "2. Repairs.", words: "Section 6 is replaced with this: Landlord shall repair and replace the roof, the structure and all building systems at Landlord’s sole expense." },
  { head: "3. No other changes.", words: "All other terms remain in effect." },
];

/** Each word arrives in turn, so it carries its place in the whole page. */
const WRITTEN = (() => {
  let i = 0;
  const words = (text: string) => text.split(" ").map((word) => ({ word, i: i++ }));
  return DRAFT.map((p) => ({ head: p.head ? words(p.head) : [], words: words(p.words) }));
})();

function Words({ words }: { words: { word: string; i: number }[] }) {
  return words.map(({ word, i }) => (
    <span key={i}>
      <span className="contract-word" style={step(i)}>
        {word}
      </span>{" "}
    </span>
  ));
}

function Amendment() {
  return (
    <Sheet
      kind="contract-amendment"
      name="Lease amendment"
      standing={
        <>
          <span className="contract-before">Writing</span>
          <span className="contract-after text-cta-ink">Ready to sign</span>
          <span className="contract-signed text-ok">Signed by both</span>
        </>
      }
    >
      <p className="contract-title pt-[1.05em] text-[1.72em] leading-[1.2] font-semibold tracking-[-0.015em]">First Amendment to Lease</p>
      <div className="mt-[1.35em] flex flex-col gap-[1.2em] leading-[1.6]">
        {WRITTEN.map((p, i) => (
          <p key={i}>
            {p.head.length ? (
              <b className="font-semibold">
                <Words words={p.head} />
              </b>
            ) : null}
            <Words words={p.words} />
          </p>
        ))}
      </div>
      <div className="contract-signers mt-[2.1em] grid grid-cols-2 gap-[1.6em]">
        <Signer n={0} side="Landlord" name="Marcus Reed, Manager" company="Alder Street Partners LLC" at="2:14 PM">
          <path pathLength={1} d="M10 52C16 30 22 14 28 12c4-1 1 22 2 34 5-16 13-34 19-35 5 0-1 26 1 37 1 4 5 2 8-2" />
          <path pathLength={1} d="M58 46c4-9 12-12 14-7 1 5-8 13-11 9-2-4 7-12 12-11-2 6-2 12 2 11 4-2 6-10 9-11 2 0 0 5 3 5 3-1 5-6 9-6-5 0-9 11-4 12 5 0 9-9 13-12-3 7-4 12 0 12s7-10 9-12c1 5 6 8 2 12-3 2-6 0-6-2" />
          <path pathLength={1} d="M142 50C145 36 148 24 152 14c9-6 21-1 16 10-4 7-13 9-18 9 8 3 11 15 21 16 6 0 14-6 13-12-1-4-9-1-9 6 0 7 9 7 14 2 5-1 11-4 10-9-1-4-9-1-9 6 0 7 9 7 14 2 4-5 9-7 14-6-7-1-13 8-8 11 7 2 14-16 17-34-4 14-8 33-2 34 7 1 14-6 28-9" />
        </Signer>
        <Signer n={1} side="Tenant" name="Nora Vale, Owner" company="Vale Bakery LLC" at="3:02 PM">
          <path pathLength={1} d="M12 54C15 38 20 20 25 14c5 8 11 30 17 36 3-12 6-28 13-39" />
          <path pathLength={1} d="M56 42c-6 1-9 9-4 11 6 1 11-8 8-11-2-2-6 0-4 3 3 4 9 0 13-3 1 4-1 8 0 11 3-7 7-12 12-10-1 0-1 2 1 2 3-1 5-3 8-3-6-1-11 9-6 11 5 1 10-7 11-11-2 6-3 12 2 11 5-1 8-5 12-9" />
          <path pathLength={1} d="M132 13c4 12 8 26 12 39 6-13 14-30 25-39M172 41c-6-1-12 9-7 11 5 1 10-7 12-11-3 6-3 12 2 11 9-3 17-22 18-36-7 6-11 34-4 36 6 0 10-6 9-10-2-3-7 1-6 6 1 6 11 6 22 0 10-5 20-6 34-4" />
        </Signer>
      </div>
    </Sheet>
  );
}

function Signer({ n, side, name, company, at, children }: { n: number; side: string; name: string; company: string; at: string; children: ReactNode }) {
  return (
    <div className="font-sans" style={step(n)}>
      <span className="text-[0.76em] text-muted">{side}</span>
      <span className="contract-field relative mt-[0.35em] block border-b border-ink/35">
        <svg viewBox="0 0 264 66" fill="none" className="contract-ink block h-auto w-full text-[#14284a]">
          {children}
        </svg>
      </span>
      <span className="mt-[0.7em] block text-[0.84em] font-medium">{name}</span>
      <span className="block text-[0.76em] text-muted">{company}</span>
      <span className="contract-time mt-[0.45em] block text-[0.76em] font-medium text-ok">Signed {at}</span>
    </div>
  );
}
