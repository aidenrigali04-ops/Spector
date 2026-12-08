import { cn } from "@/lib/cn";
import { FolderOpen, Hand, Paperclip, PenLine, Sparkles } from "lucide-react";
import { JPARK, MAILBOX, OPEN_EMAIL, PEOPLE } from "./sample-data";
import {
  Avatar,
  InertButton,
  ModuleScreen,
  PageHeader,
  Panel,
  SearchField,
  SourceMarker,
  StatusTag,
} from "./shared";

/** Email: the mailbox filed by client and matter, one message open, and a drafted reply waiting for approval. */
export function EmailScreen() {
  const mail = OPEN_EMAIL;
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Mail filed to each client and matter, with replies drafted for you to approve."
        action="Compose email"
        icon={PenLine}
      />

      <div className="grid gap-6 @4xl:grid-cols-[20rem_minmax(0,1fr)]">
        <Panel
          title="Inbox"
          description="Filed by client and matter"
          bodyClassName="flex flex-col gap-4"
        >
          <SearchField label="Search mail" placeholder="Search mail" />
          {MAILBOX.map((group) => (
            <section
              key={group.filed.name}
              aria-label={`${group.filed.client}, ${group.filed.name}`}
              className="flex flex-col gap-1"
            >
              <h3 className="flex items-center gap-2 text-xs font-medium text-muted">
                <FolderOpen aria-hidden className="size-3.5" />
                {group.filed.client} · {group.filed.name}
              </h3>
              <ul className="flex flex-col">
                {group.messages.map((m) => (
                  <li
                    key={m.subject}
                    aria-current={m.open ? "true" : undefined}
                    className={cn(
                      "flex flex-col gap-1 rounded-md px-2 py-2",
                      m.open && "bg-surface",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "flex min-w-0 items-center gap-2 text-sm",
                          m.unread && "font-semibold",
                        )}
                      >
                        {m.unread ? (
                          <span
                            aria-hidden
                            data-unread=""
                            className="size-2 shrink-0 rounded-full bg-cta"
                          />
                        ) : null}
                        <span className="min-w-0 truncate">
                          {m.unread ? <span className="sr-only">Unread: </span> : null}
                          {m.from}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted tabular-nums">{m.time}</span>
                    </div>
                    <span className="truncate text-sm">{m.subject}</span>
                    <span className="line-clamp-1 text-xs text-muted">{m.snippet}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Panel>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel title={mail.subject} description={`Filed to ${mail.filed}`}>
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <Avatar person={JPARK} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-sm font-medium">
                    {mail.from}{" "}
                    <span className="font-normal break-all text-muted">&lt;{mail.address}&gt;</span>
                  </p>
                  <p className="text-xs text-muted">
                    To {mail.to} · {mail.time}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-3 text-base">
                {mail.body.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              <p className="flex items-center gap-2 text-sm text-muted">
                <Paperclip aria-hidden className="size-4" />
                {mail.attachment}
              </p>
            </div>
          </Panel>

          <Panel
            title="Drafted reply"
            description={`From ${PEOPLE.dana.name}. Nothing is sent until you approve it.`}
            actions={<StatusTag tone="attention" icon={Hand} label="Waiting for approval" />}
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4 text-base">
                {mail.draft.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <Sparkles aria-hidden className="size-3.5" />
                Drafted by Spector from
                <SourceMarker label={mail.draftSource} />
              </p>
              <div className="flex flex-wrap gap-2">
                <InertButton size="sm" variant="secondary">
                  Approve and send
                </InertButton>
                <InertButton size="sm">Edit</InertButton>
                <InertButton size="sm" variant="ghost">
                  Discard
                </InertButton>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </ModuleScreen>
  );
}
