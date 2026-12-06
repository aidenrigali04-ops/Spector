import { FIRM_ROLE_LABELS, SEED, type MemberRow } from "@spector/db";
import { Button } from "@/components/ui/button";
import { signInAs } from "./actions";

/** The "Sign in as" list: one row per seeded person. */
export function SignInList({ members }: { members: MemberRow[] }) {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-medium">Sign in</h1>
        <p className="text-small text-muted-foreground">{`Local sign-in for testing. Choose a person at ${SEED.firmName}.`}</p>
      </div>
      <ul className="flex flex-col divide-y divide-border rounded-control border border-border bg-card">
        {members.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-small font-medium">{m.name}</span>
              <span className="truncate text-caption text-muted-foreground">{FIRM_ROLE_LABELS[m.role]}</span>
              <span className="truncate text-caption text-muted-foreground">{m.email}</span>
            </div>
            <form action={signInAs.bind(null, m.userId)}>
              <Button type="submit" variant="outline" size="sm">
                {`Sign in as ${m.name.split(" ")[0]}`}
              </Button>
            </form>
          </li>
        ))}
      </ul>
      <p className="text-caption text-muted-foreground">
        This screen works only on this computer. Real sign-in replaces it before Spector goes live.
      </p>
    </div>
  );
}
