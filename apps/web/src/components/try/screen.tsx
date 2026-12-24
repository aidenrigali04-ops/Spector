"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import { Skeleton } from "@/components/ui";
import { AgreementPage, AgreementsHome, AgreementTemplates, ClauseLibrary } from "./agreements";
import { CalendarHome } from "./calendar";
import { DemoChat, DemoHome } from "./chat";
import { ClientPage, ClientsHome } from "./clients";
import { DocsHome } from "./docs";
import { InvoicePage, InvoicesHome } from "./invoices";
import { MatterPage, MattersHome } from "./matters";
import { MeetingPage, MeetingsHome } from "./meetings";
import { Messages } from "./messages";
import { useDemoOrNull, useStarts } from "./store";
import { Missing, TRY } from "./ui";

/** The editor is heavy, and only a document needs it. */
const DocScreen = dynamic(() => import("./doc-editor"), { ssr: false, loading: () => <DemoSkeleton /> });

export function DemoSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4 p-6">
      <span role="status" className="sr-only">Loading</span>
      <Skeleton className="h-7 w-44" />
      <Skeleton className="h-4 w-full max-w-xl" />
      <Skeleton className="h-40 w-full max-w-3xl" />
    </div>
  );
}

/**
 * The screen for an address under `/try`. The sample isn't on the server, so every one of them is drawn here. Next keeps
 * the last few pages out of sight as they were left, while the address moves on: each goes on drawing its own.
 */
export function DemoScreen() {
  const here = usePathname();
  const [path] = useState(here);
  const starts = useStarts();
  const ready = useDemoOrNull() !== null;
  if (!ready) return <DemoSkeleton />;
  const [product = "", id, extra] = path.slice(TRY.length).split("/").filter(Boolean).map(decodeURIComponent);
  const page = extra === undefined ? screen(product, id) : null;
  return <Fragment key={starts}>{page ?? <Missing what="page" href={TRY} back="Back to the start" />}</Fragment>;
}

function screen(product: string, id: string | undefined): ReactNode {
  switch (product) {
    case "":
      return <DemoHome />;
    case "chats":
      return id ? <DemoChat id={id} /> : <DemoHome />;
    case "clients":
      return id ? <ClientPage id={id} /> : <ClientsHome />;
    case "matters":
      return id ? <MatterPage id={id} /> : <MattersHome />;
    case "docs":
      return id ? <DocScreen id={id} /> : <DocsHome />;
    case "agreements":
      return id === "templates" ? <AgreementTemplates /> : id === "clauses" ? <ClauseLibrary /> : id ? <AgreementPage id={id} /> : <AgreementsHome />;
    case "invoices":
      return id ? <InvoicePage id={id} /> : <InvoicesHome />;
    case "calendar":
      return id ? null : <CalendarHome />;
    case "meetings":
      return id ? <MeetingPage id={id} /> : <MeetingsHome />;
    case "messages":
      return <Messages id={id ?? null} />;
    default:
      return null;
  }
}
