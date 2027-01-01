"use client";

import { ChevronLeft, Inbox } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { OutboxMessage } from "@/server/agreements/queries";
import { EmptyState, Segmented, Skeleton } from "../ui";
import { OutboxList } from "./outbox";

/** The outbox: waiting messages first, as a mail app's Outbox, and every message on the second tab. */
export function OutboxPage({ messages, all, timeZone, now }: { messages: OutboxMessage[]; all: boolean; timeZone: string; now: string }) {
  const router = useRouter();
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[960px] px-4 pt-4 pb-12 md:px-8">
        <Link href="/agreements" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Agreements
        </Link>
        <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">Outbox</h1>
            <p className="mt-0.5 max-w-[60ch] text-sm text-muted">
              Spector doesn&apos;t send email yet. Each message waits here: copy its link into your own email or open it in your mail
              app, and Spector notes that it went.
            </p>
          </div>
          <Segmented<"waiting" | "all">
            aria-label="Show"
            value={all ? "all" : "waiting"}
            onValueChange={(v) => router.replace(v === "all" ? "/agreements/outbox?show=all" : "/agreements/outbox", { scroll: false })}
            options={[
              { value: "waiting", label: "Waiting" },
              { value: "all", label: "All" },
            ]}
          />
        </header>
        <div className="mt-5">
          {messages.length === 0 ? (
            <EmptyState art={<Inbox aria-hidden className="size-6 text-icon" />} title={all ? "Nothing sent yet" : "Nothing waiting"}>
              {all ? "Messages appear here when an agreement is sent for signature." : "Every message has been sent on."}
            </EmptyState>
          ) : (
            <OutboxList messages={messages} timeZone={timeZone} now={now} />
          )}
        </div>
      </div>
    </div>
  );
}

export function OutboxPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pt-4 md:px-8" role="status" aria-busy aria-label="Loading the outbox">
      <Skeleton className="h-7 w-32" />
      <Skeleton className="mt-6 h-16 w-full" />
      <Skeleton className="mt-2 h-16 w-full" />
    </div>
  );
}
