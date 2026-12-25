"use client";

import { clsx } from "clsx";
import { ChevronsUpDown, FileText, Menu as MenuIcon, MessageSquare, RotateCcw, Search, SquarePen, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as RadixDialog } from "radix-ui";
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ProductLogo, SpectorMark, type Product } from "@/components/brand/logos";
import { RAIL_ROW } from "@/components/shell/rail-row";
import { Toasts, type Toast } from "@/components/shell/toasts";
import { FIRST_QUESTION_KEY, SITE_LINKS, START_TRIAL, TRIAL_NOTE, type FirstStep } from "@/components/site/links";
import { Avatar, Button, Dialog, IconButton, Kbd, Monogram, TooltipProvider } from "@/components/ui";
import { MODULES } from "@/lib/modules";
import { useDayOfMonth } from "@/lib/use-day-of-month";
import { FIRM } from "./data/people";
import { OwnWorkDialog } from "./own-work";
import { clientName, newId, startOver, update, useDemoOrNull } from "./store";
import type { Demo } from "./types";
import { DemoShellContext, TRY, useDemoShell, type DemoShellApi } from "./ui";

/**
 * The demo workspace's frame at `/try`: the same rail and top bar as the real one, on a sample firm that lives in the
 * visitor's tab. It uses none of the workspace's data code (try-isolation.test.ts holds it to that).
 */
export function DemoShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [finding, setFinding] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [step, setStep] = useState<FirstStep | null>(null);

  const notify = useCallback<DemoShellApi["notify"]>((text, options) => {
    setToasts((t) => [...t.slice(-2), { id: Date.now() + Math.random(), text, ...options }]);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const undo = useCallback((toast: Toast) => {
    void toast.undo?.run();
    setToasts((t) => t.map((x) => (x.id === toast.id ? { id: x.id, text: toast.undo!.done } : x)));
  }, []);

  const api = useMemo<DemoShellApi>(
    () => ({
      notify,
      own: (s) => (setDrawer(false), setStep(s)),
      signUp: (question) => {
        try {
          if (question?.trim()) sessionStorage.setItem(FIRST_QUESTION_KEY, question.trim().slice(0, 2000));
        } catch {
          // Storage refused: sign-up still works, without the question.
        }
        router.push(SITE_LINKS.startFree);
      },
      ask: (question, file) => {
        const id = startChat(question, file);
        router.push(`${TRY}/chats/${id}`);
      },
    }),
    [notify, router],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFinding((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const find = () => {
    setDrawer(false);
    setFinding(true);
  };

  return (
    <DemoShellContext.Provider value={api}>
      <TooltipProvider>
        <div className="flex h-dvh overflow-hidden bg-desk text-sm">
          <nav aria-label="Main" className="hidden w-[var(--rail-w)] shrink-0 flex-col md:flex">
            <Rail onFind={find} />
          </nav>
          <RadixDialog.Root open={drawer} onOpenChange={setDrawer}>
            <RadixDialog.Portal>
              <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-drawer)] animate-fade bg-[rgb(14_20_34/0.24)] md:hidden" />
              <RadixDialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-[var(--z-drawer)] flex w-[270px] flex-col bg-desk shadow-modal outline-none md:hidden">
                <RadixDialog.Title className="sr-only">Menu</RadixDialog.Title>
                <Rail onFind={find} onNavigate={() => setDrawer(false)} close={<IconButton label="Close menu" onClick={() => setDrawer(false)}><X /></IconButton>} />
              </RadixDialog.Content>
            </RadixDialog.Portal>
          </RadixDialog.Root>

          <div className="flex min-w-0 flex-1 flex-col bg-paper md:border-l md:border-line">
            <header className="flex h-[var(--topbar-h)] shrink-0 items-center gap-2 border-b border-line px-2 md:px-4">
              <IconButton label="Open menu" className="md:hidden" onClick={() => setDrawer(true)}>
                <MenuIcon />
              </IconButton>
              <p className="min-w-0 flex-1 truncate text-sm text-muted">
                <span className="font-medium text-ink">Sample firm</span>
                <span className="hidden sm:inline">. Change anything you like. It stays in this tab.</span>
              </p>
              <Button variant="ghost" size="sm" onClick={() => setResetting(true)} aria-label="Start over">
                <RotateCcw aria-hidden /> <span className="hidden sm:inline">Start over</span>
              </Button>
              <Button variant="primary" size="sm" onClick={() => api.signUp()}>
                {START_TRIAL}
              </Button>
            </header>
            <main className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto">{children}</main>
          </div>
        </div>

        {step ? <OwnWorkDialog step={step} onClose={() => setStep(null)} /> : null}
        {finding ? <Finder onClose={() => setFinding(false)} /> : null}
        <Dialog
          open={resetting}
          onOpenChange={setResetting}
          title="Start the sample over?"
          description="Everything you changed in the sample firm goes back to how it was."
          footer={
            <>
              <Button onClick={() => setResetting(false)}>Keep my changes</Button>
              <Button
                variant="primary"
                onClick={() => {
                  startOver();
                  setResetting(false);
                  router.push(TRY);
                  notify("The sample is back to the start");
                }}
              >
                Start over
              </Button>
            </>
          }
        />
        <Toasts toasts={toasts} onDismiss={dismiss} onUndo={undo} />
      </TooltipProvider>
    </DemoShellContext.Provider>
  );
}

/** A new chat holding one question, at the top of the rail's list. */
function startChat(question: string, file = false): string {
  const id = newId("chat");
  update((d) => ({ ...d, chats: [{ id, title: question.slice(0, 80), turns: [{ id: newId("turn"), question, answer: null, file }] }, ...d.chats].slice(0, 20) }));
  return id;
}

function Rail({ onFind, onNavigate, close }: { onFind: () => void; onNavigate?: () => void; close?: ReactNode }) {
  const { own, signUp } = useDemoShell();
  return (
    <>
      <div className="flex h-[52px] shrink-0 items-center justify-between pr-2 pl-3.5">
        <Link href="/" className="flex items-center gap-2 rounded-md" aria-label="Spector home page">
          <SpectorMark size={22} />
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Spector</span>
        </Link>
        {close}
      </div>
      <div className="flex flex-col gap-px px-2">
        <button type="button" onClick={() => own("firm")} aria-label={`${FIRM.name}, a sample. Set up your own firm`} className={clsx(RAIL_ROW, "h-9! font-medium text-ink!")}>
          <Monogram name={FIRM.name} /> <span className="truncate">{FIRM.name}</span>
          <ChevronsUpDown aria-hidden className="ml-auto" />
        </button>
        <Link href={TRY} onClick={onNavigate} className={RAIL_ROW}>
          <SquarePen aria-hidden /> New chat
        </Link>
        <button type="button" onClick={onFind} className={RAIL_ROW}>
          <Search aria-hidden /> Search
          <span aria-hidden className="ml-auto hidden md:inline">
            <Kbd>⌘K</Kbd>
          </span>
        </button>
      </div>
      <div className="scroll-quiet mt-4 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <Suspense fallback={<RailList pathname={null} />}>
          <RailHere onNavigate={onNavigate} />
        </Suspense>
      </div>
      <div className="mx-2 rounded-lg bg-paper p-3 shadow-xs ring-1 ring-line">
        <p className="font-medium">Ready for your own work?</p>
        <p className="mt-0.5 text-muted">{TRIAL_NOTE}</p>
        <Button variant="primary" className="mt-3 w-full" onClick={() => signUp()}>
          {START_TRIAL}
        </Button>
        <p className="mt-2 text-center text-xs text-muted">
          Have one?{" "}
          <Link href={SITE_LINKS.signIn} className="font-medium text-cta-ink hover:underline">
            Sign in
          </Link>
        </p>
      </div>
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <Avatar name="Dana Okafor" size="md" />
        <span className="min-w-0 text-sm">
          <span className="block truncate font-medium text-ink">Dana Okafor</span>
          <span className="block text-xs text-muted">You, in this sample</span>
        </span>
      </div>
    </>
  );
}

function RailHere({ onNavigate }: { onNavigate?: () => void }) {
  return <RailList pathname={usePathname()} onNavigate={onNavigate} />;
}

/** What waits on you in a product, as the rail's number. */
function waiting(d: Demo | null, slug: string): number {
  if (!d) return 0;
  if (slug === "messages") return d.channels.reduce((n, c) => n + c.unread, 0);
  if (slug === "agreements") return d.agreements.filter((a) => a.approval).length;
  return 0;
}

function RailList({ pathname, onNavigate }: { pathname: string | null; onNavigate?: () => void }) {
  const d = useDemoOrNull();
  const today = useDayOfMonth();
  const at = (href: string) => pathname !== null && (pathname === href || pathname.startsWith(`${href}/`));
  return (
    <>
      <ul className="flex flex-col gap-px">
        {MODULES.map((m) => {
          const href = `${TRY}/${m.slug}`;
          const n = waiting(d, m.slug);
          return (
            <li key={m.slug}>
              <Link href={href} onClick={onNavigate} aria-current={at(href) ? "page" : undefined} className={clsx(RAIL_ROW, at(href) && "bg-nav-hover font-medium text-ink")}>
                <ProductLogo product={m.product} size={16} day={today} />
                {m.label}
                {n > 0 ? (
                  <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-cta px-1.5 text-xs font-semibold text-cta-fg tabular-nums">
                    {n}
                    <span className="sr-only"> waiting on you</span>
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
      {d && d.chats.length > 0 ? (
        <>
          <h2 className="px-2 pt-6 pb-1.5 text-xs font-medium text-muted">Chats</h2>
          <ul className="flex flex-col gap-px">
            {d.chats.map((c) => {
              const href = `${TRY}/chats/${c.id}`;
              return (
                <li key={c.id}>
                  <Link href={href} onClick={onNavigate} aria-current={at(href) ? "page" : undefined} className={clsx(RAIL_ROW, at(href) && "bg-nav-hover font-medium text-ink")}>
                    <span className="truncate">{c.title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </>
  );
}

interface Hit {
  href: string;
  title: string;
  detail: string;
  product: Product | null;
}

function hits(d: Demo, text: string): Hit[] {
  const all: Hit[] = [
    ...d.clients.map((c) => ({ href: `${TRY}/clients/${c.id}`, title: c.name, detail: c.contact, product: "clients" as const })),
    ...d.matters.map((m) => ({ href: `${TRY}/matters/${m.id}`, title: m.name, detail: `${m.number}, ${clientName(d, m.client)}`, product: "matters" as const })),
    ...d.docs.map((x) => ({ href: `${TRY}/docs/${x.id}`, title: x.title, detail: `${x.kind}, ${clientName(d, x.client) || "Not filed"}`, product: "docs" as const })),
    ...d.agreements.map((a) => ({ href: `${TRY}/agreements/${a.id}`, title: a.name, detail: clientName(d, a.client), product: "agreements" as const })),
    ...d.invoices.map((i) => ({ href: `${TRY}/invoices/${i.id}`, title: `Invoice ${i.number}`, detail: clientName(d, i.client), product: "invoices" as const })),
    ...d.meetings.map((m) => ({ href: `${TRY}/meetings/${m.id}`, title: m.title, detail: "Meeting notes", product: "meetings" as const })),
    ...d.chats.map((c) => ({ href: `${TRY}/chats/${c.id}`, title: c.title, detail: "Chat", product: null })),
  ];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return MODULES.map((m) => ({ href: `${TRY}/${m.slug}`, title: m.label, detail: m.blurb, product: m.product }));
  return all.filter((h) => words.every((w) => `${h.title} ${h.detail}`.toLowerCase().includes(w))).slice(0, 12);
}

/** Search across the sample firm: type, arrow down, Enter. */
function Finder({ onClose }: { onClose: () => void }) {
  const d = useDemoOrNull();
  const router = useRouter();
  const [text, setText] = useState("");
  const [on, setOn] = useState(0);
  const list = d ? hits(d, text) : [];
  const go = (h: Hit | undefined) => {
    if (!h) return;
    onClose();
    router.push(h.href);
  };
  return (
    <RadixDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-palette)] animate-fade bg-[rgb(14_20_34/0.32)]" />
        <RadixDialog.Content aria-describedby={undefined} className="fixed top-[12vh] left-1/2 z-[var(--z-palette)] flex max-h-[70vh] w-[min(600px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-lg bg-paper text-ink shadow-modal outline-none">
          <RadixDialog.Title className="sr-only">Search the sample firm</RadixDialog.Title>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search aria-hidden className="size-4 text-icon" />
            <input
              role="combobox"
              aria-expanded
              aria-controls="demo-find"
              aria-activedescendant={list[on] ? `demo-find-${on}` : undefined}
              aria-label="Search clients, matters and documents"
              placeholder="Search clients, matters and documents"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setOn(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setOn((i) => Math.max(0, Math.min(list.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  go(list[on]);
                }
              }}
              className="h-13 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
            />
          </div>
          <ul id="demo-find" role="listbox" aria-label="Results" className="scroll-quiet overflow-y-auto p-2">
            {list.map((h, i) => (
              <li
                key={h.href}
                id={`demo-find-${i}`}
                role="option"
                aria-selected={i === on}
                onPointerMove={() => setOn(i)}
                onClick={() => go(h)}
                className={clsx("flex cursor-pointer items-center gap-3 rounded-md px-3 py-2", i === on && "bg-surface")}
              >
                {h.product ? <ProductLogo product={h.product} size={18} /> : <MessageSquare aria-hidden className="size-4 text-icon" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{h.title}</span>
                  <span className="block truncate text-muted">{h.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          {list.length === 0 ? (
            <p className="flex items-center gap-2 px-5 pb-5 text-muted">
              <FileText aria-hidden className="size-4" /> Nothing in the sample matches “{text}”.
            </p>
          ) : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
