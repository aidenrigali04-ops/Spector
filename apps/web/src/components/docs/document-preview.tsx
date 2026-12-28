"use client";

import { ProductLogo } from "../brand/logos";
import Link from "next/link";
import type { DocumentChip } from "@/server/docs/mentions";
import { Block, Empty, PreviewLoad } from "../crm/preview-parts";
import { PersonValue, Prop } from "../crm/record-parts";
import { summaryStore } from "../crm/summary-store";
import { useShell, type ContextRef } from "../shell/shell-context";
import { buttonClass } from "../ui";
import { filingLabel } from "./filing";

/*
 * What a document chip opens beside the text (Task 12), as the client and matter previews are: the
 * document's title, what it's filed under, its owner, when it last changed and its first lines, then
 * Open document. Read from /api/docs/mentions/document/[id] as the signed-in person: a document they
 * can't open (deleted, in the trash, behind a wall, another firm's) reads as unavailable, the same in
 * every case.
 */

const documents = summaryStore<DocumentChip>(
  (id) => `/api/docs/mentions/document/${encodeURIComponent(id)}`,
);

export function DocumentPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = documents.useSummary(id, nonce);
  return (
    <PreviewLoad current={current} what="document" onRetry={() => documents.retry(id)}>
      {(doc) => <Summary doc={doc} />}
    </PreviewLoad>
  );
}

function Summary({ doc }: { doc: DocumentChip }) {
  const { openRecord, dismissRecord } = useShell();
  const { client, matter } = doc.filing;
  // Filed under opens the matter (or the client) in the preview, as the title bar's chip does.
  const filed: ContextRef = matter
    ? { kind: "matter", id: matter.id, label: matter.title }
    : { kind: "client", id: client.id, label: client.name };
  return (
    <div className="flex flex-col gap-5 p-4 md:p-5">
      <div>
        <header className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface text-icon">
            <ProductLogo product="docs" size={22} />
          </span>
          <h2 className="min-w-0 flex-1 text-lg leading-tight font-semibold break-words text-ink">
            {doc.title}
          </h2>
        </header>
        <div className="mt-4 flex flex-wrap gap-2">
          {/* The document, in place of its preview; a ⌘- or Ctrl-click opens it in a new tab. */}
          <Link
            href={`/docs/${doc.id}`}
            className={buttonClass("primary", "sm")}
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey)
                dismissRecord();
            }}
          >
            Open document
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <Prop label="Filed under" className="col-span-2">
          <button
            type="button"
            onClick={() => openRecord(filed)}
            className="max-w-full truncate rounded-sm text-left font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
          >
            {filingLabel(doc.filing)}
          </button>
        </Prop>
        <Prop label="Owner">
          <PersonValue name={doc.owner} />
        </Prop>
        <Prop label="Modified">
          <time title={doc.exact}>{doc.when}</time>
        </Prop>
      </dl>

      <Block title="First lines">
        {doc.lines.length ? (
          <div className="rounded-md border border-line bg-paper px-4 py-3 font-serif text-sm leading-relaxed text-ink-2">
            {doc.lines.map((line, i) =>
              line.heading ? (
                <p key={i} className="mb-1.5 font-semibold text-ink last:mb-0">
                  {line.text}
                </p>
              ) : (
                <p key={i} className="mb-1.5 line-clamp-3 last:mb-0">
                  {line.text}
                </p>
              ),
            )}
          </div>
        ) : (
          <Empty>This document is empty.</Empty>
        )}
      </Block>
    </div>
  );
}
