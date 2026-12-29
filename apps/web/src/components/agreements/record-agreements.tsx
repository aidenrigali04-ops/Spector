"use client";

import { agreementsHref } from "@spector/core/agreements";
import { FileSignature, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { templatesForNewAgreement } from "@/app/(paper)/(app)/agreements/actions";
import type { RecordAgreements as Loaded } from "@/server/agreements/record";
import type { PropertyChoices } from "../crm/properties";
import { Section } from "../crm/record-frame";
import { useShell } from "../shell/shell-context";
import { Button, Skeleton } from "../ui";
import { NewAgreementDialog } from "./new-agreement-dialog";
import { OnboardingChecklist } from "./onboarding-checklist";

/*
 * The Agreements section of a client's or a matter's record, as a CRM record shows an e-signature tool's
 * documents: the signed agreements, the five last to complete (who signed, the value, when, and the signed copy),
 * how many are still out for signature or in draft, and New agreement, filed under this record. It reads its own
 * list, so the record's loaders don't wait for it. On a matter whose engagement was signed, what's left to do comes
 * first, as a section of its own.
 */

type State = { key: string; result: Loaded | "failed" };

/** Reads in flight, by record: one read however many times the section mounts at once; let go once answered. */
const reads = new Map<string, Promise<Loaded>>();

export function readRecordAgreements(kind: "client" | "matter", id: string): Promise<Loaded> {
  const key = `${kind}:${id}`;
  const held = reads.get(key);
  if (held) return held;
  const list = fetch(`/api/agreements/records/${kind}/${id}`).then((res) =>
    res.ok ? (res.json() as Promise<Loaded>) : Promise.reject(new Error(String(res.status))),
  );
  const done = () => {
    if (reads.get(key) === list) reads.delete(key);
  };
  list.then(done, done);
  reads.set(key, list);
  return list;
}

/** "2 out for signature · 1 draft", or null with neither. */
export function pendingText(out: number, drafts: number): string | null {
  const parts = [out ? `${out} out for signature` : null, drafts ? `${drafts} ${drafts === 1 ? "draft" : "drafts"}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function RecordAgreements({
  kind,
  id,
  choices,
  readOnly = false,
}: {
  kind: "client" | "matter";
  id: string;
  /** The record is deleted, or only theirs to view: nothing new is filed under it. */
  readOnly?: boolean;
  /** On a matter's record: what its checklist offers when opening the matter needs something filled in. Without them,
   * nothing is confirmed or opened from here. */
  choices?: PropertyChoices;
}) {
  const { notify } = useShell();
  const key = `${kind}:${id}`;
  const [state, setState] = useState<State | null>(null);
  const [templates, setTemplates] = useState<Awaited<ReturnType<typeof templatesForNewAgreement>>>(null);
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    readRecordAgreements(kind, id).then(
      (result) => {
        if (live) setState({ key, result });
      },
      (err: unknown) => {
        if (!live) return;
        console.error("[spector] Could not read a record's agreements", err);
        // Read again and failed: what's shown stays.
        setState((now) => (now?.key === key && now.result !== "failed" ? now : { key, result: "failed" }));
      },
    );
    return () => {
      live = false;
    };
  }, [kind, id, key, version]);

  const result = state?.key === key ? state.result : null;
  const loaded = result && result !== "failed" ? result : null;

  // The templates are read the first time New agreement is asked for, not with every record.
  const start = async () => {
    if (!loaded?.client || opening) return;
    if (templates) {
      setOpen(true);
      return;
    }
    setOpening(true);
    const got = await templatesForNewAgreement().catch(() => null);
    setOpening(false);
    if (!got) {
      notify("Couldn't load the templates. Try again.", { tone: "danger" });
      return;
    }
    setTemplates(got);
    setOpen(true);
  };

  const pending = loaded ? pendingText(loaded.out, loaded.drafts) : null;
  // The same agreements the counts beside it are of: the matter's, or the client's.
  const seeAll = kind === "matter" ? agreementsHref({ matter: id }) : loaded?.client ? agreementsHref({ client: loaded.client.id }) : "/agreements";

  return (
    <>
      {loaded?.onboarding && choices ? (
        <OnboardingChecklist data={loaded.onboarding} choices={choices} onReread={() => setVersion((v) => v + 1)} />
      ) : null}
      <Section
        title="Agreements"
        count={loaded?.signedCount}
        action={
          readOnly ? null : (
            <Button variant="ghost" size="xs" disabled={!loaded?.client || opening} onClick={start} className="shrink-0">
              <Plus aria-hidden />
              New agreement
            </Button>
          )
        }
      >
        {result === null ? (
          <ul aria-hidden className="flex flex-col gap-2.5 py-1">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i}>
                <Skeleton className="h-4 w-3/4" />
              </li>
            ))}
          </ul>
        ) : result === "failed" ? (
          <p className="text-sm text-muted">Could not load agreements.</p>
        ) : (
          <>
            {result.signed.length ? (
              <ul className="flex flex-col">
                {result.signed.map((a) => (
                  <li key={a.id} className="py-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <FileSignature aria-hidden className="size-3.5 shrink-0 text-ok" />
                      <Link
                        href={`/agreements/${a.id}`}
                        className="truncate rounded-sm py-0.5 text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
                      >
                        {a.title}
                      </Link>
                    </span>
                    <p className="flex min-w-0 items-center gap-1.5 pl-5 text-xs text-muted">
                      <span className="truncate">{a.signers ? `Signed by ${a.signers}` : "Signed"}</span>
                      {a.value ? (
                        <>
                          <span aria-hidden>·</span>
                          <span className="shrink-0 tabular-nums">{a.value}</span>
                        </>
                      ) : null}
                      <span aria-hidden>·</span>
                      <time title={a.exact} className="shrink-0">
                        {a.when}
                      </time>
                      <span aria-hidden>·</span>
                      <a
                        href={`/agreements/${a.id}/certificate`}
                        target="_blank"
                        rel="noopener"
                        className="shrink-0 rounded-sm py-1 text-cta-ink hover:underline"
                      >
                        Signed copy
                      </a>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No signed agreements yet.</p>
            )}
            {pending || result.signedCount > result.signed.length || result.signed.length ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm">
                {pending ? <span className="text-xs text-muted">{pending}</span> : null}
                <Link href={seeAll} className="rounded-sm py-0.5 text-cta-ink underline-offset-[3px] hover:underline">
                  See all
                </Link>
              </p>
            ) : null}
          </>
        )}
        {templates && loaded?.client ? (
          <NewAgreementDialog
            open={open}
            onOpenChange={setOpen}
            templates={templates.templates}
            describes={templates.describes}
            initialTemplate={null}
            initialClient={loaded.client}
            initialMatter={kind === "matter" ? id : null}
          />
        ) : null}
      </Section>
    </>
  );
}
