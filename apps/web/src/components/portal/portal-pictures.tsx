import { clsx } from "clsx";

/*
 * The portal's drawings, in the firm's own colour: what's being asked for (a page photographed flat, a letter to sign, a
 * question to answer), and each thing on file. They say nothing the words beside them don't, so they're hidden from
 * screen readers, and none has a word on it that could be taken for the client's own paper.
 */

const LINES = "#c4cad5";
const INKED = "#1c2f63";

function Sheet({ children }: { children: React.ReactNode }) {
  return (
    <>
      <rect x="84" y="38" width="200" height="262" rx="3" fill="#0e1422" opacity=".14" transform="translate(6 8)" />
      <rect x="84" y="38" width="200" height="262" rx="3" fill="#fff" />
      <path d="M106 68H192" stroke="#161a24" strokeWidth="8" strokeLinecap="round" />
      {children}
    </>
  );
}

const PICTURES = {
  /** All four corners of the page in the picture, as a good photo of one has. */
  photo: (
    <>
      <g transform="rotate(-3 180 150) translate(22 12) scale(.88)">
        <Sheet>
          <path d="M106 98H262M106 114H254M106 130H264M106 146H228M106 174H260M106 190H264M106 206H246M106 222H258M106 250H196" stroke={LINES} strokeWidth="5" strokeLinecap="round" />
        </Sheet>
      </g>
      <path d="M58 44V20H82M278 20H302V44M58 262V286H82M278 286H302V262" fill="none" stroke="var(--brand)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  letter: (
    <g transform="rotate(-3 180 150) translate(8 14)">
      <Sheet>
        <path d="M106 98H262M106 114H254M106 130H264M106 146H228M106 174H260M106 190H246" stroke={LINES} strokeWidth="5" strokeLinecap="round" />
        <path d="M106 256H232" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" />
        <path d="M106 240l10 10M116 240l-10 10" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" />
      </Sheet>
    </g>
  ),
  words: (
    <g transform="translate(-4 12)">
      <rect x="66" y="26" width="196" height="92" rx="12" fill="#fff" />
      <path d="M90 58H236M90 82H190" stroke={LINES} strokeWidth="7" strokeLinecap="round" />
      <rect x="110" y="140" width="196" height="106" rx="12" fill="var(--brand)" />
      <path d="M134 172H280M134 194H268M134 216H212" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
    </g>
  ),
} as const;
export type PictureOf = keyof typeof PICTURES;

/** Beside the first thing to do. */
export function TodoPicture({ of, className }: { of: PictureOf; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 360 300" className={clsx("block h-auto w-full max-w-[440px]", className)}>
      {PICTURES[of]}
    </svg>
  );
}

/** A letter, signed: beside signing in. */
export function SignedLetter({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="50 34 450 500" className={clsx("block h-auto overflow-visible", className)}>
      <g transform="rotate(5 300 300)">
        <rect x="150" y="60" width="330" height="520" rx="4" fill="#000" opacity=".22" />
        <rect x="136" y="46" width="330" height="520" rx="4" fill="#dfe3ea" />
      </g>
      <g transform="rotate(-4 260 300)">
        <rect x="82" y="62" width="340" height="530" rx="4" fill="#000" opacity=".2" />
        <rect x="70" y="50" width="340" height="530" rx="4" fill="#fff" />
        <path d="M106 96H196" stroke={LINES} strokeWidth="7" strokeLinecap="round" />
        <text x="102" y="146" fontSize="27" fontWeight="600" fill="#161a24">
          Engagement letter
        </text>
        <path d="M106 180H372M106 202H358M106 224H376M106 246H300M106 284H370M106 306H378M106 328H262" stroke={LINES} strokeWidth="7" strokeLinecap="round" />
        <path d="M102 416H300" stroke="#8a93a3" strokeWidth="2" />
        <path
          d="M112 408c10-46 26-54 24-20s-6 26 4 6 22-14 22 0 12 10 20-6 14 16 26 10 10-46 18-48-14 52 2 50 20-20 30-12 14 8 36-2"
          fill="none"
          stroke={INKED}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

/** What they sent, on its way: pages, stacked. */
export function SentPages({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 240 190" className={clsx("block", className)}>
      {[
        [8, "#b8c3d6"],
        [3, "#dbe1eb"],
        [-3, "#fff"],
      ].map(([turn, fill]) => (
        <rect key={turn} x="42" y="30" width="156" height="240" rx="4" fill={String(fill)} transform={`rotate(${turn} 120 200)`} />
      ))}
      <g transform="rotate(-3 120 200)">
        <path d="M62 62H122" stroke="#161a24" strokeWidth="7" strokeLinecap="round" />
        <path d="M62 88H180M62 102H172M62 116H182M62 130H150M62 156H180M62 170H174" stroke={LINES} strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Above the button that adds them. */
export function PagesToAdd() {
  return (
    <svg aria-hidden viewBox="0 0 132 112" className="h-[104px] w-auto">
      <rect x="18" y="18" width="62" height="84" rx="3" fill="#c9d0dc" transform="rotate(-9 50 60)" />
      <g transform="rotate(7 80 60)">
        <rect x="50" y="14" width="66" height="88" rx="3" fill="#0e1422" opacity=".14" />
        <rect x="47" y="11" width="66" height="88" rx="3" fill="#fff" />
        <path d="M57 26H86" stroke="#161a24" strokeWidth="4" strokeLinecap="round" />
        <path d="M57 40H102M57 50H98M57 60H103M57 70H88" stroke={LINES} strokeWidth="3.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

const ON_FILE = {
  letter: (
    <>
      <rect x="6" y="3" width="52" height="66" rx="3" fill="#fff" stroke={LINES} strokeWidth="1.5" />
      <path d="M14 15H36" stroke="#161a24" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 25H50M14 32H46M14 39H49" stroke={LINES} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M15 58c3-10 6-11 5.500-4s4-5 5.500-2 3 3 5-1 3 4 6 1 5-3 10-2" fill="none" stroke={INKED} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  pages: (
    <>
      <g fill="#fff" stroke={LINES} strokeWidth="1.5">
        <rect x="15" y="4" width="43" height="56" rx="3" />
        <rect x="6" y="12" width="43" height="56" rx="3" />
      </g>
      <path d="M13 23H30" stroke="#161a24" strokeWidth="3" strokeLinecap="round" />
      <path d="M13 33H41M13 40H38M13 47H41M13 54H31" stroke={LINES} strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
  words: (
    <>
      <rect x="4" y="9" width="44" height="22" rx="5" fill="#fff" stroke={LINES} strokeWidth="1.5" />
      <path d="M12 20H34" stroke={LINES} strokeWidth="3" strokeLinecap="round" />
      <rect x="14" y="37" width="46" height="27" rx="5" fill="var(--brand)" />
      <path d="M22 47H51M22 54H41" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
} as const;

/** Beside something that's done. */
export function OnFile({ of }: { of: keyof typeof ON_FILE }) {
  return (
    <svg aria-hidden viewBox="0 0 64 72" className="h-[72px] w-16 shrink-0 max-sm:h-14 max-sm:w-12">
      {ON_FILE[of]}
    </svg>
  );
}
