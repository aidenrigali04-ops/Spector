import { clsx } from "clsx";
import { CircleAlert, CircleCheck, PenLine, type LucideIcon } from "lucide-react";
import { SpectorMark } from "@/components/brand/logos";

/*
 * What a lawyer sees in their assistant once Spector is added: the assistant's draft, then what Spector found in it.
 * Brown is real and its words are the opinion's (347 U.S. at 495). Varghese is the case a chatbot made up for a 2023
 * court filing (Mata v. Avianca), the same one the setup's test prompt uses.
 */
const ROWS: { Icon: LucideIcon; mark: string; text: string; title: string; body: React.ReactNode; state: string }[] = [
  {
    Icon: PenLine,
    mark: "text-warn-mark",
    text: "text-warn",
    title: "Brown v. Board of Education, 347 U.S. 483, 495 (1954)",
    body: (
      <>
        The draft said <s className="text-danger">&ldquo;separate schools&rdquo;</s>. The opinion says <b className="font-medium text-ok">&ldquo;separate educational facilities&rdquo;</b>.
      </>
    ),
    state: "Quote fixed",
  },
  {
    Icon: CircleAlert,
    mark: "text-danger-mark",
    text: "text-danger",
    title: "Varghese v. China Southern Airlines, 925 F.3d 1339 (11th Cir. 2019)",
    body: "No opinion matches this citation. Marked as not verified.",
    state: "Not found",
  },
  {
    Icon: CircleCheck,
    mark: "text-ok-mark",
    text: "text-ok",
    title: "Plessy v. Ferguson, 163 U.S. 537 (1896)",
    body: "The case, its court and year, and the point all match.",
    state: "Verified",
  },
];

/** The sample, as a chat window. `compact` drops the question and the draft, for the closing card. */
export function ConnectSample({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={clsx("flex flex-col gap-4 text-left text-[14px] leading-[1.5] text-ink [text-shadow:none]", compact ? "px-5 pt-5 sm:px-7 sm:pt-7" : "p-5 sm:p-7", className)}>
      {compact ? null : (
        <>
          <p className="ml-auto max-w-[85%] rounded-xl bg-surface px-4 py-2.5">Write the paragraph on segregated schools, with authority.</p>
          <p className="max-w-[62ch] font-serif text-[15.5px] leading-[1.6] text-ink-2 max-sm:hidden">
            The Court held that &ldquo;separate schools are inherently unequal,&rdquo; <i>Brown v. Board of Education</i>, 347 U.S. 483, 495 (1954), rejecting <i>Plessy v. Ferguson</i>, 163 U.S. 537 (1896), for public schools. <i>See also Varghese v. China Southern Airlines</i>, 925 F.3d 1339 (11th Cir. 2019).
          </p>
        </>
      )}
      <p className="flex items-center gap-2 font-semibold">
        <SpectorMark size={20} /> Spector checked 3 citations
      </p>
      <ul className="-mt-1 border-t border-line">
        {ROWS.map((r) => (
          <li key={r.title} className="flex gap-3 border-b border-line py-3 last:border-b-0">
            <r.Icon className={clsx("mt-0.5 size-4 shrink-0", r.mark)} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <b className="block font-medium">{r.title}</b>
              <span className="block text-[13.5px] text-ink-2">{r.body}</span>
            </span>
            <span className={clsx("shrink-0 text-[12.5px] font-medium", r.text)}>{r.state}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
