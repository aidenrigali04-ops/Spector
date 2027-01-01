"use client";

import { shownWords, typedMark } from "@spector/core";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { factSourcePages, factSourceRecords, factSourceText, linkFactSource } from "@/app/(paper)/(app)/matters/[id]/actions";
import { PassagePicker, type PickedPassage } from "@/components/records/passage-picker";
import { Button, Callout, Dialog, Field, Select, Spinner } from "@/components/ui";
import {
  ADD_SOURCE_COPY,
  CHANGE_SOURCE_COPY,
  LINK_SOURCE_COPY,
  REMOVE_SOURCE_COPY,
  SOURCE_FAILED_COPY,
  SOURCE_NO_PAGE_COPY,
  SOURCE_NO_RECORDS,
  SOURCE_PASSAGE_HINT,
  SOURCE_UNREAD_COPY,
  SOURCE_VERIFIED_NOTE,
} from "@/lib/fact-sheet-copy";
import type { FactRecordSource } from "@/lib/fact-source";

/** A fact's passage: its file and page, which open it, and the words. */
export function FactSourceLine({ source, quote }: { source: FactRecordSource; quote: string | null }) {
  return (
    <span className="flex flex-col gap-1 text-xs break-words text-muted">
      <span>
        Source:{" "}
        {source.href ? (
          <Link href={source.href} className="text-cta-ink underline-offset-4 hover:underline">
            {source.label}
          </Link>
        ) : (
          source.label
        )}
        {typedMark(source.typed)}
      </span>
      {quote ? <span>“{shownWords(quote)}”</span> : null}
      {source.note ? <span className="text-ink-2">{source.note}</span> : null}
    </span>
  );
}

type Answer<T> = { ok: true; found: T } | { ok: false; error: string };
/** A dropped connection reads as any other failed read. */
const asked = <T,>(run: Promise<Answer<T>>): Promise<Answer<T>> => run.catch(() => ({ ok: false, error: SOURCE_UNREAD_COPY }));

/**
 * "Add source": pick one of the matter's records, a page of it, and the words on it that a typed-in fact rests on. With a
 * passage linked already it picks another, or takes it off. The version it was opened on goes with it, so two people can't
 * overwrite each other.
 */
export function FactSourceDialog({
  matterId,
  fact,
  linked,
  from,
  onClose,
  onDone,
}: {
  matterId: string;
  fact: { id: string; versionId: string; label: string; value: string; classification: string };
  /** It has a passage already. */
  linked: boolean;
  /** The record and page that passage is on, to start there. */
  from: { fileId: string; pageNo: number } | null;
  onClose: () => void;
  onDone: (change: "linked" | "removed") => void;
}) {
  const [opened] = useState(fact.versionId);
  const [start] = useState(from);
  const [records, setRecords] = useState<{ id: string; name: string }[] | null>(null);
  const [fileId, setFileId] = useState("");
  const [pages, setPages] = useState<Extract<Awaited<ReturnType<typeof factSourcePages>>, { ok: true }>["found"] | null>(null);
  const [pageId, setPageId] = useState("");
  const [text, setText] = useState<string | null>(null);
  const [passage, setPassage] = useState<PickedPassage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  // Only the last thing asked for is shown: an earlier page may answer after it.
  const last = useRef(0);

  async function openPage(file: string, page: { id: string; pageNo: number }) {
    const mine = ++last.current;
    setPageId(page.id);
    setText(null);
    setPassage(null);
    setError(null);
    const r = await asked(factSourceText(file, page.pageNo));
    if (mine !== last.current) return;
    if (!r.ok) setError(r.error);
    else if (r.found?.id !== page.id) setError(SOURCE_NO_PAGE_COPY);
    else setText(r.found.text);
  }
  async function openRecord(id: string, at?: number) {
    const mine = ++last.current;
    setFileId(id);
    setPages(null);
    setPassage(null);
    setError(null);
    const r = await asked(factSourcePages(id));
    if (mine !== last.current) return;
    if (!r.ok) return setError(r.error);
    const page = r.found.find((p) => p.pageNo === at) ?? r.found[0];
    if (!page) return setError(SOURCE_NO_PAGE_COPY);
    setPages(r.found);
    await openPage(id, page);
  }
  const openFirst = useRef(openRecord);
  useEffect(() => {
    let here = true;
    void asked(factSourceRecords(matterId)).then((r) => {
      if (!here) return;
      if (!r.ok) return setError(r.error);
      setRecords(r.found);
      const record = r.found.find((f) => f.id === start?.fileId) ?? (r.found.length === 1 ? r.found[0] : undefined);
      if (record) void openFirst.current(record.id, record.id === start?.fileId ? start.pageNo : undefined);
    });
    return () => {
      here = false;
    };
  }, [matterId, start]);

  const save = (p: PickedPassage | null) =>
    begin(async () => {
      setError(null);
      const r = await linkFactSource({ matterId, factId: fact.id, expectedVersion: opened, passage: p }).catch(() => ({ ok: false as const, error: SOURCE_FAILED_COPY }));
      if (r.ok) onDone(p ? "linked" : "removed");
      else setError(r.error);
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={linked ? CHANGE_SOURCE_COPY : ADD_SOURCE_COPY} description={`${fact.label}: ${fact.value}`} width={640}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (passage) save(passage);
        }}
      >
        {fact.classification === "verified" ? <Callout>{SOURCE_VERIFIED_NOTE}</Callout> : null}
        {records === null ? (
          error ? null : (
            <p className="flex items-center gap-2 text-sm text-muted" role="status">
              <Spinner /> Loading the matter&apos;s records
            </p>
          )
        ) : records.length === 0 ? (
          <p className="text-sm text-ink-2">{SOURCE_NO_RECORDS}</p>
        ) : (
          <Field label="Record">
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={fileId}
                placeholder="Choose a record"
                onValueChange={(v) => void openRecord(v)}
                options={records.map((r) => ({ value: r.id, label: r.name }))}
              />
            )}
          </Field>
        )}
        {fileId && pages ? (
          <PassagePicker
            key={fileId}
            pages={pages}
            pageId={pageId}
            onPage={(id) => {
              const page = pages.find((p) => p.id === id);
              if (page) void openPage(fileId, page);
            }}
            // A page that couldn't be read has its error below, not a spinner.
            text={text ?? (error ? "" : null)}
            hint={SOURCE_PASSAGE_HINT}
            onPick={setPassage}
          />
        ) : null}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {linked ? (
            <Button type="button" variant="ghost" className="mr-auto" disabled={pending} onClick={() => save(null)}>
              {REMOVE_SOURCE_COPY}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !passage}>
            {LINK_SOURCE_COPY}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
