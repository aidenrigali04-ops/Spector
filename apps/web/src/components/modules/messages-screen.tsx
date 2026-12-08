import { cn } from "@/lib/cn";
import { StatusBadge } from "@/components/ui";
import { ArrowUp, FileText, Hash, Lock, MessageSquarePlus, User } from "lucide-react";
import type { ReactNode } from "react";
import { CHANNEL_GROUPS, THREAD, type Person } from "./sample-data";
import {
  Avatar,
  InertButton,
  InertInput,
  ModuleScreen,
  PageHeader,
  Panel,
  SearchField,
} from "./shared";

/** Messages: channels per client and matter, one thread, and an @Spector answer with its sources. */
export function MessagesScreen() {
  const t = THREAD;
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Talk with the team next to the client and matter each conversation is about."
        action="New message"
        icon={MessageSquarePlus}
      />

      <div className="grid gap-6 @4xl:grid-cols-[16rem_minmax(0,1fr)]">
        <Panel title="Channels" bodyClassName="flex flex-col gap-4">
          <SearchField label="Search messages" placeholder="Search messages" />
          {CHANNEL_GROUPS.map((g) => (
            <section key={g.title} aria-label={g.title} className="flex flex-col gap-1">
              <h3 className="text-xs font-medium text-muted">{g.title}</h3>
              <ul className="flex flex-col">
                {g.channels.map((c) => {
                  const current = c.name === t.channel;
                  const direct = g.title === "Direct messages";
                  return (
                    <li
                      key={c.name}
                      aria-current={current ? "true" : undefined}
                      className={cn(
                        "flex items-center gap-2 rounded-md px-2 py-2 text-sm",
                        (current || c.unread > 0) && "font-medium",
                        current && "bg-surface",
                      )}
                    >
                      {direct ? (
                        <User aria-hidden className="size-4 shrink-0 text-muted" />
                      ) : (
                        <Hash aria-hidden className="size-4 shrink-0 text-muted" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      {c.unread > 0 ? (
                        <span
                          data-unread=""
                          className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-cta px-1.5 text-xs leading-none font-medium text-cta-fg tabular-nums"
                        >
                          {c.unread}
                          <span className="sr-only"> unread</span>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </Panel>

        <Panel
          title={`# ${t.channel}`}
          description={t.access}
          actions={
            <span className="flex items-center gap-1 text-xs text-muted">
              <Lock aria-hidden className="size-3.5" />
              Private
            </span>
          }
        >
          <div className="flex flex-col gap-6">
            <ol className="flex flex-col gap-4">
              {t.messages.map((m) => (
                <Message key={m.time + m.who.name} who={m.who} time={m.time}>
                  <p className="text-base">{m.text}</p>
                </Message>
              ))}

              <li className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-cta text-xs font-medium text-cta-fg"
                >
                  S
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-md border border-line p-4">
                  <p className="text-sm">
                    <span className="font-medium">Spector</span>{" "}
                    <span className="text-muted">{t.answer.time}</span>
                  </p>
                  <p className="text-base">{t.answer.text}</p>
                  <section aria-label="Sources" className="flex flex-col gap-2">
                    <h4 className="text-xs font-medium text-muted">Sources</h4>
                    <ul className="flex flex-col gap-2">
                      {t.answer.sources.map((s) => (
                        <li
                          key={s.label}
                          className="flex flex-col items-start gap-1 text-sm @xl:flex-row @xl:items-center @xl:gap-2"
                        >
                          {s.kind === "case" ? (
                            <StatusBadge status="verified" />
                          ) : (
                            <FileText aria-hidden className="size-4 shrink-0 text-muted" />
                          )}
                          <span className="min-w-0">{s.label}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              </li>

              <Message who={t.reply.who} time={t.reply.time}>
                <p className="text-base">{t.reply.text}</p>
              </Message>
            </ol>

            <div className="flex items-center gap-2 rounded-md border border-line p-2">
              <InertInput
                aria-label={`Message #${t.channel}`}
                placeholder={`Message #${t.channel}`}
                className="h-10 border-0"
              />
              <InertButton
                size="icon"
                variant="secondary"
                aria-label="Send"
                className="rounded-full"
              >
                <ArrowUp aria-hidden />
              </InertButton>
            </div>
          </div>
        </Panel>
      </div>
    </ModuleScreen>
  );
}

function Message({ who, time, children }: { who: Person; time: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Avatar person={who} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-sm">
          <span className="font-medium">{who.name}</span> <span className="text-muted">{time}</span>
        </p>
        {children}
      </div>
    </li>
  );
}
