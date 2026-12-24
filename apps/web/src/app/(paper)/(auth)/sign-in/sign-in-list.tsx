import { FIRM_ROLE_LABELS, SEED, type MemberRow } from "@spector/db";
import { Button } from "@/components/ui";
import type { SignUpIntent } from "@/lib/sign-up";
import { signInAs } from "./actions";

/**
 * Local testing's "Sign in as" list: one row per seeded person, then anyone who signed up on this computer (S2), and
 * the note that it works only here.
 */
export function SignInList({ members, others = [], intent }: { members: MemberRow[]; others?: MemberRow[]; intent?: SignUpIntent }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{`Local sign-in for testing. Choose a person at ${SEED.firmName}.`}</p>
      <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
        {members.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">{m.name}</span>
              <span className="truncate text-xs text-muted">{FIRM_ROLE_LABELS[m.role]}</span>
              <span className="truncate text-xs text-muted">{m.email}</span>
            </div>
            <form action={signInAs.bind(null, m.userId, intent)}>
              <Button type="submit" variant="secondary" size="sm">
                {`Sign in as ${m.name.split(" ")[0]}`}
              </Button>
            </form>
          </li>
        ))}
      </ul>
      {others.length > 0 ? (
        <section aria-labelledby="local-sign-ups" className="flex flex-col gap-2">
          <h3 id="local-sign-ups" className="text-sm font-medium">
            Signed up on this computer
          </h3>
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {others.map((m) => (
              <li key={`${m.userId}:${m.firmId}`} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{m.name}</span>
                  <span className="truncate text-xs text-muted">{`${FIRM_ROLE_LABELS[m.role]} · ${m.firmName}`}</span>
                  <span className="truncate text-xs text-muted">{m.email}</span>
                </div>
                <form action={signInAs.bind(null, m.userId, intent)}>
                  <Button type="submit" variant="secondary" size="sm">
                    {`Sign in as ${m.name.split(" ")[0]}`}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-muted">
        This screen works only on this computer. Real sign-in replaces it before Spector goes live.
      </p>
    </div>
  );
}
