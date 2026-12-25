"use client";

import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { courtListener } from "@/components/site/cites/books";
import { useIsWide } from "@/components/shell/use-layout";
import { FOCUS_RING, IconButton, Sheet, buttonClass } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { CaseRead } from "./answers";
import { CASE_FILE, CASE_PAGES } from "./data/case-file";
import { DocView, PdfPages } from "./doc-view";
import { toDoc } from "./markup";
import { useDemo } from "./store";
import type { Demo } from "./types";
import { TRY } from "./ui";

/** What a chat has open beside it: a document, at a passage an answer quotes, or a case one quotes. */
export type Opened = { doc: string; quote: string | null } | { read: CaseRead; quote: string };

const titleOf = (d: Demo, o: Opened) => ("read" in o ? o.read.name : (d.docs.find((x) => x.id === o.doc)?.title ?? (o.doc === CASE_FILE.doc ? CASE_FILE.name : "Document")));

/** What is open, and where the keyboard was when it opened: it goes back there. */
export function useOpened() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const from = useRef<HTMLElement | null>(null);
  const open = useCallback((next: Opened) => {
    from.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpened(next);
  }, []);
  const close = useCallback(() => {
    setOpened(null);
    from.current?.focus({ preventScroll: true });
  }, []);
  return { opened, open, close };
}

/** Beside the chat where there is room, and over it where there isn't. */
export function PassagePanel({ opened, onClose }: { opened: Opened | null; onClose: () => void }) {
  const wide = useIsWide();
  const d = useDemo();
  if (!wide) return <PassageSheet opened={opened} onClose={onClose} />;
  if (!opened) return null;
  return (
    <aside
      aria-label={titleOf(d, opened)}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="flex w-[440px] shrink-0 flex-col border-l border-line bg-paper xl:w-[500px]"
    >
      <div className="flex min-h-12 items-center gap-2 border-b border-line py-2 pr-2 pl-6">
        <p className="min-w-0 flex-1 truncate font-medium">{titleOf(d, opened)}</p>
        <OpenDocument opened={opened} />
        <IconButton label="Close" size="sm" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto p-6">
        <Passage opened={opened} takesKeys />
      </div>
    </aside>
  );
}

export function PassageSheet({ opened, onClose }: { opened: Opened | null; onClose: () => void }) {
  const d = useDemo();
  return (
    <Sheet open={opened !== null} onOpenChange={(o) => !o && onClose()} title={opened ? titleOf(d, opened) : ""} width={640} footer={opened && "doc" in opened ? <OpenDocument opened={opened} /> : undefined}>
      {opened ? <Passage opened={opened} /> : null}
    </Sheet>
  );
}

function OpenDocument({ opened }: { opened: Opened }) {
  const d = useDemo();
  if (!("doc" in opened) || !d.docs.some((x) => x.id === opened.doc)) return null;
  return (
    <Link href={`${TRY}/docs/${opened.doc}`} className={buttonClass("secondary", "sm")}>
      Open in Docs
    </Link>
  );
}

/** What is open, at its passage. The keyboard can stand on it, so its keys scroll it; `takesKeys`: from the moment it opens, since it was asked for. */
function Passage({ opened, takesKeys = false }: { opened: Opened; takesKeys?: boolean }): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takesKeys) box.current?.focus({ preventScroll: true });
    scrollWithin(box.current?.querySelector<HTMLElement>("[data-passage]"), { block: "center" });
  }, [opened, takesKeys]);
  return (
    <div ref={box} tabIndex={0} role="group" aria-label={"read" in opened ? "The quote" : "The document"} className={cn("rounded-md", FOCUS_RING)}>
      {"read" in opened ? <CaseQuote {...opened} /> : <DocumentQuote {...opened} />}
    </div>
  );
}

function DocumentQuote({ doc, quote }: { doc: string; quote: string | null }) {
  const d = useDemo();
  // The PDF came with the question, so it opens whatever has become of the one in Docs.
  const pages = useMemo(() => (doc === CASE_FILE.doc ? CASE_PAGES.map(toDoc) : null), [doc]);
  if (pages) return <PdfPages pages={pages} mark={quote} />;
  const body = d.docs.find((x) => x.id === doc)?.body;
  return body ? <DocView body={body} mark={quote} className="text-[15px]" /> : <p className="text-muted">You deleted this document from the sample.</p>;
}

function CaseQuote({ read, quote }: { read: CaseRead; quote: string }) {
  return (
    <div className="flex flex-col items-start gap-5">
      <p className="text-muted">{read.citation}</p>
      <blockquote data-passage className="border-l-2 border-line-strong pl-4 font-serif text-[16px] leading-relaxed">
        “{quote}”
      </blockquote>
      <p>This quote is on page {read.page} of the opinion, word for word.</p>
      <a href={courtListener(...read.at)} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
        Read the opinion <ExternalLink aria-hidden />
      </a>
    </div>
  );
}
