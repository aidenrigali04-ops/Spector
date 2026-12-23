import { useId } from "react";

/*
 * The envelope the letter goes into, drawn in parts so the letter can slide between them: the lined inside and the open
 * flap behind it, the pocket in front. Every part is as wide as the envelope; the body is 1000 by 560 and the flap 1000
 * by 330 in the drawings' own units. contact.css places and moves them.
 */

/** Blue, white, pale blue, white, on a slant: the edge of an airmail envelope. */
const Stripes = ({ id }: { id: string }) => (
  <pattern id={id} width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
    <rect width="60" height="60" fill="#fff" />
    <rect width="16" height="60" fill="#2457f5" />
    <rect x="30" width="16" height="60" fill="#a9c1ff" />
  </pattern>
);

/** The lining: Spector's hexagon, again and again. */
const Lining = ({ id }: { id: string }) => (
  <pattern id={id} width="34.64" height="60" patternUnits="userSpaceOnUse">
    <rect width="34.64" height="60" fill="#2457f5" />
    <path d="M17.32 0v10L0 20v20l17.32 10v10M17.32 10l17.32 10v20L17.32 50" fill="none" stroke="#86a6ff" strokeWidth="2.4" />
  </pattern>
);

const draw = { width: "100%", height: "100%", preserveAspectRatio: "none", "aria-hidden": true, className: "block" } as const;

/** The inside of the back, seen while the envelope is open. */
export function EnvelopeInside() {
  const id = useId();
  return (
    <svg {...draw} viewBox="0 0 1000 560">
      <defs>
        <Lining id={`${id}l`} />
      </defs>
      <rect width="1000" height="560" rx="14" fill="#1b46d3" />
      <rect width="1000" height="560" rx="14" fill={`url(#${id}l)`} />
      <rect width="1000" height="560" rx="14" fill="#0b2a99" opacity="0.28" />
    </svg>
  );
}

/** The flap has two faces: lined while it's open, plain once it's shut. */
export function EnvelopeFlap() {
  const id = useId();
  return (
    <>
      <span className="env-face">
        <svg {...draw} viewBox="0 0 1000 330">
          <defs>
            <Lining id={`${id}l`} />
          </defs>
          <path d="M0 330 462 18Q500-6 538 18L1000 330Z" fill="#f3f6ff" />
          <path d="M66 330 474 52Q500 35 526 52L934 330Z" fill={`url(#${id}l)`} />
        </svg>
      </span>
      <span className="env-face env-face-out">
        <svg {...draw} viewBox="0 0 1000 330">
          <defs>
            <linearGradient id={`${id}p`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f2f5ff" />
              <stop offset="1" stopColor="#fff" />
            </linearGradient>
          </defs>
          <path d="M0 0H1000L538 312Q500 336 462 312Z" fill={`url(#${id}p)`} />
          <path d="M0 0 462 312Q500 336 538 312L1000 0" fill="none" stroke="#c4d2f6" strokeWidth="3" />
        </svg>
      </span>
    </>
  );
}

/** The front the letter slides behind: two side flaps with the bottom one folded up over them. */
export function EnvelopePocket() {
  const id = useId();
  return (
    <svg {...draw} viewBox="0 0 1000 560">
      <defs>
        <Stripes id={`${id}s`} />
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f6f8ff" />
          <stop offset="1" stopColor="#dbe5fd" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#f6f8ff" />
          <stop offset="1" stopColor="#dbe5fd" />
        </linearGradient>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#eef3ff" />
        </linearGradient>
        <filter id={`${id}f`} x="-5%" y="-20%" width="110%" height="130%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <clipPath id={`${id}k`}>
          <path d="M0 0H1000V546Q1000 560 986 560H14Q0 560 0 546Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}k)`}>
        <path d="M0 0 520 344 0 560Z" fill={`url(#${id}a)`} />
        <path d="M1000 0 480 344 1000 560Z" fill={`url(#${id}b)`} />
        <path d="M0 0 500 331M1000 0 500 331" stroke="#fff" strokeWidth="3" />
        <path d="M-20 572 456 284Q500 258 544 284L1020 572Z" fill="#17379c" opacity="0.26" filter={`url(#${id}f)`} />
        <path d="M-20 580 458 292Q500 268 542 292L1020 580Z" fill={`url(#${id}c)`} />
        <path d="M9 0V537Q9 551 23 551H977Q991 551 991 537V0" fill="none" stroke={`url(#${id}s)`} strokeWidth="18" />
      </g>
    </svg>
  );
}

/** The hexagon that holds the flap down. */
export function Seal() {
  return (
    <span className="env-seal">
      <svg viewBox="0 0 100 112" width="100%" height="100%" aria-hidden="true" className="absolute inset-0 overflow-visible">
        <path d="M50 3 95 28a6 6 0 0 1 3 5v46a6 6 0 0 1-3 5L53 109a6 6 0 0 1-6 0L5 84a6 6 0 0 1-3-5V33a6 6 0 0 1 3-5L47 3a3 3 0 0 1 3 0Z" fill="#2457f5" />
      </svg>
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size brand mark; no optimisation needed. */}
      <img src="/brand/spector-logo-white.png" alt="" width={34} height={34} className="relative w-[52%]" />
    </span>
  );
}

/** The front, addressed: what was sent, who from and where the answer goes. It stays as the visitor's receipt. */
export function EnvelopeFront({ name, firm, about, email, date }: { name: string; firm: string; about: string; email: string; date: string }) {
  const id = useId();
  return (
    <span className="env-front">
      <svg {...draw} viewBox="0 0 1000 560" className="absolute inset-0">
        <defs>
          <Stripes id={`${id}s`} />
        </defs>
        <rect width="1000" height="560" rx="14" fill={`url(#${id}s)`} />
        <rect x="18" y="18" width="964" height="524" rx="5" fill="#fdfdff" />
      </svg>
      <span className="env-from">
        <b>{name}</b>
        {firm ? <span>{firm}</span> : null}
      </span>
      <span aria-hidden="true" className="env-stamp">
        <span>
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size brand mark; no optimisation needed. */}
          <img src="/brand/spector-logo-white.png" alt="" width={40} height={40} />
          Spector
        </span>
      </span>
      <svg aria-hidden="true" viewBox="0 0 220 100" className="env-postmark">
        <g fill="none" stroke="currentColor" strokeWidth="2.4">
          <circle cx="50" cy="50" r="46" />
          <circle cx="50" cy="50" r="31" strokeWidth="1.6" />
          <path d="M100 26c14-9 26 9 40 0s26 9 40 0 24 6 36 2M102 42c14-9 26 9 40 0s26 9 40 0 24 6 34 2M102 58c14-9 26 9 40 0s26 9 40 0 24 6 34 2M100 74c14-9 26 9 40 0s26 9 40 0 24 6 36 2" strokeLinecap="round" />
        </g>
        <text x="50" y="47" textAnchor="middle" fontSize="13" fontWeight="600" fill="currentColor">
          {date.split(", ")[0]}
        </text>
        <text x="50" y="62" textAnchor="middle" fontSize="13" fontWeight="600" fill="currentColor">
          {date.split(", ")[1]}
        </text>
      </svg>
      <span className="env-to">
        <b>Spector</b>
        <span>About {about}</span>
      </span>
      <span className="env-reply">
        <span>Reply to</span> {email}
      </span>
    </span>
  );
}
