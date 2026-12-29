"use client";

import { changedAgo } from "@spector/core";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import type { KeepAnswer, KeepUpToDate, ToolUpdates } from "@/lib/integrations/tools";
import { Button, Switch } from "../ui";

/*
 * The switch that keeps what came from a tool up to date, on the tool's page in Integrations and where an import ends.
 * It's off until they turn it on. Where nothing has been brought in there's nothing to keep, and it isn't shown.
 */

const RECONNECT = new Set<KeepUpToDate["stopped"]>(["not_connected", "expired", "other_account"]);

/** How it stands, in a sentence or two. */
export function updatesLine(tool: string, now: KeepUpToDate, clock: Date, timeZone: string): string {
  if (now.stopped === "other_account") return `Changes have stopped coming in, as a different ${tool} account is connected now. Connect the one your clients came from, or bring some in from this one.`;
  if (now.stopped === "expired" || now.stopped === "not_connected") return `Changes have stopped coming in. They carry on once ${tool} is connected again.`;
  if (now.stopped === "colleague") return `Yours had stopped, so a colleague keeps this ${tool} account up to date now.`;
  if (now.stopped === "not_allowed") return "This was turned off when you could no longer import.";
  if (!now.on) return "";
  const every = "Spector checks when you open Clients, at most once an hour.";
  if (!now.checkedAt) return every;
  const found = now.changed ? `${now.changed.toLocaleString("en-US")} ${now.changed === 1 ? "record was" : "records were"} updated.` : "Nothing needed updating.";
  return `Checked ${changedAgo(new Date(now.checkedAt), clock, timeZone)}. ${found} ${every}`;
}

/** What's new there, which waits for them: nothing comes in by itself. */
export const waitingLine = (tool: string, waiting: string) => `New in ${tool} since you last brought some in: ${waiting}.`;

/** Nothing anyone changed here is written over, so the two can differ. */
export const differingLine = (tool: string, { n, more }: NonNullable<KeepUpToDate["differing"]>) =>
  `${more ? "At least " : ""}${n.toLocaleString("en-US")} ${n === 1 ? "detail here isn't" : "details here aren't"} what ${tool} has.`;

export function KeepUpToDateSwitch({
  tool,
  updates,
  connected,
  history = false,
  className,
}: {
  tool: string;
  updates: ToolUpdates;
  connected: boolean;
  /** Links to Import history, where what it changed is listed. For a page that doesn't already. */
  history?: boolean;
  className?: string;
}) {
  const [now, setNow] = useState<KeepUpToDate | null>(null);
  const [doing, setDoing] = useState<"looking" | "saving" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [title, about] = [useId(), useId()];

  async function run(what: "looking" | "saving", work: () => Promise<KeepAnswer>): Promise<KeepUpToDate | null> {
    setDoing(what);
    setProblem(null);
    const answer = await work().catch((): KeepAnswer => ({ ok: false, keeper: null }));
    setDoing(null);
    if (answer.ok) {
      setNow(answer.now);
      return answer.now;
    }
    setProblem(
      answer.keeper
        ? `${answer.keeper} already keeps this ${tool} account up to date for the firm.`
        : what === "looking"
          ? `${tool} couldn't be checked just now. Try again in a moment.`
          : "That wasn't saved. Try again in a moment.",
    );
    return null;
  }
  const look = () => run("looking", updates.look);
  async function keep(on: boolean) {
    const then = await run("saving", () => updates.keep(on));
    if (then?.on && connected) await look();
  }

  useEffect(() => {
    let here = true;
    updates.read().then(
      (read) => {
        if (!here) return;
        setNow(read);
        // Connected again since it stopped: it carries on from there without being asked.
        if (connected && read?.on && RECONNECT.has(read.stopped)) void look();
      },
      () => {},
    );
    return () => {
      here = false;
    };
    // Once for each connection: `look` is made again with every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updates, connected]);

  if (!now || (!connected && !now.on)) return null;
  const line = doing === "looking" ? `Checking what has changed in ${tool}…` : (problem ?? updatesLine(tool, now, new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone));
  return (
    <section aria-labelledby={title} className={className}>
      <div className="flex items-start justify-between gap-4">
        <h3 id={title} className="text-lg font-semibold">
          Keep up to date
        </h3>
        <Switch checked={now.on} disabled={doing !== null} onCheckedChange={(on) => void keep(on)} aria-labelledby={title} aria-describedby={about} className="mt-1" />
      </div>
      <p id={about} className="max-w-prose text-md text-ink-2">
        When details change in {tool}, they change here too, unless someone has changed them in Spector. New records wait until you bring them in, and nothing in {tool} is changed.
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="status" className="flex min-w-0 max-w-prose flex-1 basis-60 flex-col gap-1 text-base text-muted">
          <p>{line}</p>
          {now.waiting && doing !== "looking" ? <p className="text-ink">{waitingLine(tool, now.waiting)}</p> : null}
          {now.differing && doing !== "looking" ? (
            <p>
              {differingLine(tool, now.differing)}{" "}
              <Link href="/clients/data-quality?show=hubspot" className="text-cta-ink underline-offset-2 hover:underline">
                Choose which to keep
              </Link>
            </p>
          ) : null}
        </div>
        {now.on && connected ? (
          <div className="flex items-center gap-2">
            {history ? (
              <Link href="/clients/imports" className="text-base text-ink-2 hover:text-cta-ink hover:underline hover:underline-offset-2">
                Import history
              </Link>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => void look()} disabled={doing !== null}>
              Check now
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
