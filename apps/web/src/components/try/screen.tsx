"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState, type ComponentType } from "react";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { Skeleton } from "@/components/ui";
import { useDemoOrNull, useStarts } from "./store";
import { Missing, TRY } from "./ui";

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

/** Fetches the other screens' scripts once the one on screen has had the connection to itself, so moving about doesn't wait for one. The editor is large: it comes with the first document. */
let fetched = false;
function useOthersLater() {
  useEffect(() => {
    if (fetched) return;
    const timer = setTimeout(() => {
      fetched = true;
      void Promise.all([import("./chat"), import("./docs"), import("./clients"), import("./matters"), import("./agreements"), import("./invoices"), import("./calendar"), import("./meetings"), import("./messages")]).catch(() => {
        // Offline, or a newer version is out: a screen asks for its own script again when it's opened.
      });
    }, 2500);
    return () => clearTimeout(timer);
  }, []);
}

type Draw = ComponentType<{ id?: string }>;
/** The first page. It shows no dates, so the server draws it whole and nobody waits to read it. */
const atOnce = (Screen: Draw): Draw =>
  function AtOnce(props) {
    useOthersLater();
    return (
      <KeepsEarly>
        <Screen {...props} />
      </KeepsEarly>
    );
  };
/** Any other screen, once the browser has the sample: its dates are counted from the visitor's own today, which the server can't know. */
const whenReady = (Screen: Draw): Draw =>
  function WhenReady(props) {
    useOthersLater();
    return useDemoOrNull() ? <Screen {...props} /> : <DemoSkeleton />;
  };

/*
 * Each product's screens are a script of their own, so a page carries the one it shows. The page names it, so it comes
 * with the page and not after it.
 */
const Home = dynamic(() => import("./chat").then((m) => atOnce(m.DemoHome)), { loading: () => <DemoSkeleton /> });
const Chat = dynamic(() => import("./chat").then((m) => whenReady(({ id }) => <m.DemoChat id={id!} />)), { loading: () => <DemoSkeleton /> });
const Clients = dynamic(() => import("./clients").then((m) => whenReady(({ id }) => (id ? <m.ClientPage id={id} /> : <m.ClientsHome />))), { loading: () => <DemoSkeleton /> });
const Matters = dynamic(() => import("./matters").then((m) => whenReady(({ id }) => (id ? <m.MatterPage id={id} /> : <m.MattersHome />))), { loading: () => <DemoSkeleton /> });
const Docs = dynamic(() => import("./docs").then((m) => whenReady(() => <m.DocsHome />)), { loading: () => <DemoSkeleton /> });
const Doc = dynamic(() => import("./doc-editor").then((m) => whenReady(({ id }) => <m.default id={id!} />)), { loading: () => <DemoSkeleton /> });
const Agreements = dynamic(
  () => import("./agreements").then((m) => whenReady(({ id }) => (id === "templates" ? <m.AgreementTemplates /> : id === "clauses" ? <m.ClauseLibrary /> : id ? <m.AgreementPage id={id} /> : <m.AgreementsHome />))),
  { loading: () => <DemoSkeleton /> },
);
const Invoices = dynamic(() => import("./invoices").then((m) => whenReady(({ id }) => (id ? <m.InvoicePage id={id} /> : <m.InvoicesHome />))), { loading: () => <DemoSkeleton /> });
const Calendar = dynamic(() => import("./calendar").then((m) => whenReady(() => <m.CalendarHome />)), { loading: () => <DemoSkeleton /> });
const Meetings = dynamic(() => import("./meetings").then((m) => whenReady(({ id }) => (id ? <m.MeetingPage id={id} /> : <m.MeetingsHome />))), { loading: () => <DemoSkeleton /> });
const Messages = dynamic(() => import("./messages").then((m) => whenReady(({ id }) => <m.Messages id={id ?? null} />)), { loading: () => <DemoSkeleton /> });

/** The screen for a product's address, and for one of its records. */
const SCREENS: Record<string, { home: Draw; record?: Draw }> = {
  "": { home: Home },
  chats: { home: Home, record: Chat },
  clients: { home: Clients, record: Clients },
  matters: { home: Matters, record: Matters },
  docs: { home: Docs, record: Doc },
  agreements: { home: Agreements, record: Agreements },
  invoices: { home: Invoices, record: Invoices },
  calendar: { home: Calendar },
  meetings: { home: Meetings, record: Meetings },
  messages: { home: Messages, record: Messages },
};

/**
 * The screen for an address under `/try`. Next keeps the last few pages out of sight as they were left, while the
 * address moves on: each goes on drawing its own.
 */
export function DemoScreen() {
  const here = usePathname();
  const [path] = useState(here);
  const starts = useStarts();
  const [product = "", id, extra] = path.slice(TRY.length).split("/").filter(Boolean).map(decodeURIComponent);
  const screens = extra === undefined && Object.hasOwn(SCREENS, product) ? SCREENS[product] : undefined;
  const Screen = id ? screens?.record : screens?.home;
  return <Fragment key={starts}>{Screen ? <Screen id={id} /> : <Missing what="page" href={TRY} back="Back to the start" />}</Fragment>;
}
