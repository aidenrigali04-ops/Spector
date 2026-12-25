"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { fileSignedEngagement, takeEngagementOffMatter } from "@/app/(paper)/(app)/agreements/onboarding-actions";
import type { OnboardingResult, QueuedEngagement } from "@/server/agreements/onboarding";
import { CreateMatterSheet, type CreateMatterOptions } from "../crm/create-matter-sheet";
import { useShell } from "../shell/shell-context";
import { Button, buttonClass, Select } from "../ui";

/*
 * The intake queue: engagements that were signed with no matter to open. A lawyer or an admin picks one of the client's
 * matters, or creates it here, and the engagement's checklist opens on it. None is picked for them, though the client
 * has only one they can see: the letter may be for a matter behind a wall, and whoever sent it knows. Nothing waiting,
 * no section.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

export interface IntakeQueue {
  items: QueuedEngagement[];
  /** What Create matter offers; read only when something waits. */
  options: CreateMatterOptions;
}

export function IntakeQueueSection({ queue }: { queue: IntakeQueue }) {
  const heading = useId();
  if (!queue.items.length) return null;
  return (
    <section aria-labelledby={heading}>
      <div className="flex min-h-8 items-center gap-2">
        <h2 id={heading} className="mr-auto text-[15px] font-semibold text-ink">
          Signed, needs a matter <span className="font-normal text-muted tabular-nums">· {queue.items.length}</span>
        </h2>
        <Link href="/agreements/onboarding" className={buttonClass("ghost", "sm")}>
          Checklists
        </Link>
      </div>
      <p className="text-sm text-muted">File each one on the matter it&apos;s for. If you&apos;re not sure which, whoever sent it can file it too.</p>
      <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-card">
        {queue.items.map((e) => (
          <QueueRow key={e.id} engagement={e} options={queue.options} />
        ))}
      </ul>
    </section>
  );
}

function QueueRow({ engagement: e, options }: { engagement: QueuedEngagement; options: CreateMatterOptions }) {
  const router = useRouter();
  const { notify } = useShell();
  const [picked, setPicked] = useState("");
  const [filing, setFiling] = useState(false);
  const [creating, setCreating] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  const file = async (matterId: string) => {
    setFiling(true);
    const r = await fileSignedEngagement(e.id, matterId).catch((): OnboardingResult => ({ ok: false, message: OFFLINE }));
    setFiling(false);
    if (!r.ok) {
      notify(r.message, { tone: "danger" });
      // A matter made here is on the list now, to file it under again.
      router.refresh();
      return;
    }
    // Taken off again, it comes back to this row as it was left: with no matter picked, so it isn't filed there twice.
    setPicked("");
    notify("Filed. Its checklist is on the matter.", {
      undo: {
        run: async () => {
          const back = await takeEngagementOffMatter(e.id, matterId);
          // Back where it's filed from, to file it again.
          if (back.ok) router.push("/agreements");
          return back.ok;
        },
        done: "Taken off the matter. It needs one again.",
      },
    });
    router.push(`/matters/${matterId}`);
  };

  return (
    <li className="flex items-center gap-x-4 gap-y-2 px-4 py-3 max-md:flex-col max-md:items-stretch">
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-medium text-ink" title={e.agreement.title}>
          <Link href={`/agreements/${e.agreement.id}`} className="hover:underline">
            {e.agreement.title}
          </Link>
        </h3>
        <p className="truncate text-xs leading-5 text-muted">
          {[e.client.name, e.writtenBy ? `written by ${e.writtenBy}` : null, `signed ${e.when}`].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {e.matters.length ? (
          <>
            <div className="w-64 max-md:w-full">
              <Select
                aria-label={`Matter for ${e.agreement.title}`}
                placeholder="Pick a matter"
                value={picked}
                onValueChange={setPicked}
                options={e.matters.map((m) => ({ value: m.id, label: `${m.number} · ${m.name}` }))}
              />
            </div>
            <Button variant="primary" disabled={!picked} loading={filing} onClick={() => file(picked)}>
              File
            </Button>
          </>
        ) : null}
        <Button ref={opener} variant={e.matters.length ? "ghost" : "primary"} disabled={filing} onClick={() => setCreating(true)}>
          Create matter
        </Button>
      </div>
      <CreateMatterSheet
        client={{ id: e.client.id, name: e.client.name, practiceArea: e.client.practiceArea, responsibleId: e.client.responsibleId }}
        numbers={e.numbers}
        attorneys={options.attorneys}
        practices={options.practices}
        viewerId={options.viewerId}
        open={creating}
        onOpenChange={setCreating}
        opener={opener}
        onCreated={(id) => {
          setCreating(false);
          void file(id);
        }}
      />
    </li>
  );
}
