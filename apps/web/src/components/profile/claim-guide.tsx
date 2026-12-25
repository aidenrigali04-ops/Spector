import { Check } from "lucide-react";
import type { OwnProfileView } from "@/server/member-profiles";

/**
 * Above the editor until a first copy is published or sent for approval: the few things left before a page can go up,
 * each a link down to its place (S5). `claiming`: they came here to claim a page, so it shows even before they've said
 * they're a lawyer or a student.
 */
export function ClaimGuide({ view, claiming }: { view: OwnProfileView; claiming: boolean }) {
  const p = view.profile;
  const student = p.lawStudent;
  const known = p.practicingLawyer || student;
  if (view.live || view.latest || !(known || claiming)) return null;
  const steps = [
    ...(known ? [] : [{ href: "#profile-about", title: "Say you're a lawyer or a law student", done: false }]),
    { href: "#profile-about", title: "Add a photo", done: view.photo !== null },
    { href: "#profile-about", title: "Write a headline and a few lines about you", done: Boolean(p.headline && p.bio) },
    ...(student ? [] : [{ href: known ? "#profile-bar" : "#profile-about", title: "Add your bar admission", done: view.admissions.length > 0 }]),
    p.visibility === "firm"
      ? { href: "#profile-visibility", title: "Choose who can see it, then publish", done: false }
      : { href: "#profile-publish", title: "Publish it", done: false },
  ];
  return (
    <section aria-labelledby="claim-guide-title" className="mb-6 rounded-xl border border-line bg-paper px-5 py-4">
      <h2 id="claim-guide-title" className="text-base font-semibold text-ink">
        Finish your page
      </h2>
      <p className="mt-0.5 text-sm text-muted">
        {student ? "Firms on Spector can find you once it's published." : "Clients can open it by link as soon as you publish. It joins the directory once your bar admission is checked."}
      </p>
      <ol className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {steps.map((s, i) => (
          <li key={s.title}>
            <a href={s.href} className="flex min-h-9 items-center gap-2.5 rounded-md text-sm text-ink underline-offset-4 hover:underline">
              <span
                aria-hidden
                className={
                  s.done
                    ? "grid size-5 shrink-0 place-items-center rounded-full bg-cta text-cta-fg"
                    : "grid size-5 shrink-0 place-items-center rounded-full border border-line-strong text-[11px] font-medium text-muted tabular-nums"
                }
              >
                {s.done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className={s.done ? "text-muted" : undefined}>{s.title}</span>
              {s.done ? <span className="sr-only">, done</span> : null}
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
