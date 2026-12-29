"use client";

import { docsHomeHref, parseDocsHomeQuery } from "@spector/core/docs";
import { Plus } from "lucide-react";
import { ProductLogo } from "../brand/logos";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createDocument } from "@/app/(paper)/(app)/docs/actions";
import type { RecordDoc } from "@/server/docs/record-queries";
import { Section } from "../crm/record-frame";
import { useShell } from "../shell/shell-context";
import { Button, Skeleton } from "../ui";

/*
 * The Documents section of a client's or a matter's record: how many live documents are filed there,
 * the five last changed (title, owner, and when: the time today, the date before), New document, which
 * files one under this record without asking and opens it, and See all, which opens the Docs home
 * filtered to the record. It reads its own list, so the record's loaders don't wait for it.
 */

type Loaded = { clientId: string | null; count: number; docs: RecordDoc[] };
type State = { key: string; result: Loaded | "failed" };

/**
 * Reads in flight, by record: one read however many times the section mounts at once (the record lays it out
 * twice). Once answered, or failed, it's let go, so the record shown again reads its list again and a document
 * removed or started elsewhere a moment ago is never missing or left behind.
 */
const reads = new Map<string, Promise<Loaded>>();

export function readRecordDocuments(kind: "client" | "matter", id: string): Promise<Loaded> {
  const key = `${kind}:${id}`;
  const held = reads.get(key);
  if (held) return held;
  const list = fetch(`/api/docs/records/${kind}/${id}`).then((res) =>
    res.ok ? (res.json() as Promise<Loaded>) : Promise.reject(new Error(String(res.status))),
  );
  const done = () => {
    if (reads.get(key) === list) reads.delete(key);
  };
  list.then(done, done);
  reads.set(key, list);
  return list;
}

export function RecordDocuments({
  kind,
  id,
  readOnly = false,
}: {
  kind: "client" | "matter";
  id: string;
  /** The record is deleted, or only theirs to view: nothing new is filed under it. */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const key = `${kind}:${id}`;
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    readRecordDocuments(kind, id).then(
      (result) => {
        if (live) setState({ key, result });
      },
      (err: unknown) => {
        if (!live) return;
        console.error("[spector] Could not read a record's documents", err);
        setState({ key, result: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [kind, id, key]);

  const result = state?.key === key ? state.result : null;
  const loaded = result && result !== "failed" ? result : null;

  const create = async () => {
    if (!loaded?.clientId || busy) return;
    setBusy(true);
    let made: Awaited<ReturnType<typeof createDocument>>;
    try {
      made = await createDocument({
        clientId: loaded.clientId,
        matterId: kind === "matter" ? id : null,
        templateId: null,
      });
    } catch {
      made = { error: "failed" };
    }
    if ("error" in made) {
      setBusy(false);
      notify("Couldn't create the document. Try again.", { tone: "danger" });
      return;
    }
    // Back on the record, the list is read again and shows it.
    reads.delete(key);
    router.push(`/docs/${made.id}`);
  };

  const seeAll = docsHomeHref({ ...parseDocsHomeQuery(new URLSearchParams()), [kind]: id });

  return (
    <Section
      title="Documents"
      count={loaded?.count}
      action={
        readOnly ? null : (
          <Button
            variant="ghost"
            size="xs"
            disabled={!loaded?.clientId || busy}
            onClick={create}
            className="shrink-0"
          >
            <Plus aria-hidden />
            New document
          </Button>
        )
      }
    >
      {result === null ? (
        <ul aria-hidden className="flex flex-col gap-2.5 py-1">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i}>
              <Skeleton className="h-4 w-3/4" />
            </li>
          ))}
        </ul>
      ) : result === "failed" ? (
        <p className="text-sm text-muted">Could not load documents.</p>
      ) : result.docs.length ? (
        <>
          <ul className="flex flex-col">
            {result.docs.map((d) => (
              <li key={d.id} className="py-1.5">
                <Link
                  href={`/docs/${d.id}`}
                  className="flex min-w-0 items-center gap-2 rounded-sm text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
                >
                  <ProductLogo product="docs" size={16} />
                  <span className="truncate">{d.title}</span>
                </Link>
                <p className="flex gap-1.5 text-xs text-muted">
                  <span className="truncate">{d.owner}</span>
                  <span aria-hidden>·</span>
                  <time title={d.exact} className="shrink-0">
                    {d.when}
                  </time>
                </p>
              </li>
            ))}
          </ul>
          <Link
            href={seeAll}
            className="mt-1 inline-block rounded-sm text-sm text-cta-ink underline-offset-[3px] hover:underline"
          >
            See all
          </Link>
        </>
      ) : (
        <p className="text-sm text-muted">No documents yet.</p>
      )}
    </Section>
  );
}
