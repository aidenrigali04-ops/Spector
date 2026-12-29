"use client";

import { daysText, dividerLabel, isDirect, type NotifyLevel } from "@spector/core/messages";
import { Archive, ArchiveRestore, Briefcase, Building2, ChevronLeft, Link2, Lock, LogOut, MoreHorizontal, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Avatar, Button, IconButton, Menu, MenuContent, MenuItem, MenuTrigger, Radios, Select, Switch, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { setTopic } from "@/server/messages/actions";
import { archiveChannel, describeChannel, joinChannel, makePrivate, peopleIn, removePerson, renameChannel, setManager } from "@/server/messages/channel-actions";
import type { ChannelView } from "@/server/messages/channel";
import type { ChannelPerson } from "@/server/messages/channels";
import { placeConversation, setMuted, setNotify } from "@/server/messages/sidebar-actions";
import type { Result } from "@/server/messages/write";
import { AddPeople } from "./add-people";
import { ConfirmDialog, type ConfirmDialogProps } from "./confirm-dialog";
import { nameHint } from "./create-channel";
import { useLeaveChannel } from "./leave-channel";
import { PersonCard } from "./person-card";
import { BACK } from "./phone";
import { PresenceDot, usePersonState } from "./presence";
import { TextDialog } from "./text-dialog";
import { useChosen } from "./use-chosen";
import { useLoad, Wait } from "./use-load";
import { lookOnly, offline, useMessages } from "./use-messages";

export type DetailsTab = "about" | "members" | "settings";

/** What each choice of when to be notified is called, wherever it's made. */
export const LEVELS: Record<NotifyLevel, string> = { all: "All messages", mentions: "Mentions", nothing: "Nothing" };

/** What a conversation goes by until something is chosen for it. Mentions, chosen for all, take in direct messages. */
export const usualLevel = (usual: NotifyLevel, direct: boolean): string => LEVELS[usual === "mentions" && direct ? "all" : usual];

export interface ChannelDetailsProps {
  channel: ChannelView;
  tab: DetailsTab;
  onTab: (tab: DetailsTab) => void;
  /** When the viewer is notified, unless they chose otherwise for a conversation. */
  usual: NotifyLevel;
  /** Their own sections in the sidebar. */
  sections: { id: string; name: string }[];
  onClose: () => void;
}

/** A conversation's details beside it: what it's about, who's in it, and what you set for it. */
export function ChannelDetails({ channel, tab, onTab, onClose, ...props }: ChannelDetailsProps) {
  const direct = isDirect(channel.kind);
  const tabs: { value: DetailsTab; label: string; count?: number }[] = [
    ...(direct ? [] : [{ value: "about" as const, label: "About" }]),
    { value: "members", label: direct ? "People" : "Members", count: channel.memberCount },
    { value: "settings", label: "Settings" },
  ];
  const shown = tabs.some((t) => t.value === tab) ? tab : tabs[0]!.value;
  const panel = useRef<HTMLElement>(null);
  // It has the keyboard once it's open: the arrow keys go from tab to tab, and Esc closes it.
  useEffect(() => panel.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus({ preventScroll: true }), []);
  return (
    <aside
      ref={panel}
      aria-label="Details"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.shiftKey || e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }}
      className="flex min-h-0 w-[min(25rem,45cqw)] shrink-0 flex-col border-l border-line bg-paper @max-[46rem]:w-full @max-[46rem]:border-l-0"
    >
      <header className="flex h-[53px] shrink-0 items-center gap-1 border-b border-line pr-3 pl-5">
        <button type="button" aria-label="Back to the conversation" onClick={onClose} className={cn(BACK, "hidden @max-[46rem]:inline-flex")}>
          <ChevronLeft aria-hidden />
        </button>
        <h2 className="shrink-0 text-[17px] font-semibold text-ink">Details</h2>
        <p className="min-w-0 flex-1 truncate pl-1 text-sm text-muted">{channel.title}</p>
        <IconButton label="Close details" shortcut="⌘⇧I" onClick={onClose} className="@max-[46rem]:hidden">
          <X />
        </IconButton>
      </header>
      <Tabs<DetailsTab> aria-label="Details" value={shown} onValueChange={onTab} tabs={tabs} className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-5">
        <TabPanel value={shown} className="min-h-0 flex-1 overflow-y-auto">
          {shown === "about" ? <About channel={channel} /> : shown === "members" ? <Members channel={channel} /> : <Settings channel={channel} {...props} />}
        </TabPanel>
      </Tabs>
    </aside>
  );
}

type Editing = "name" | "topic" | "description";

function About({ channel: c }: { channel: ChannelView }) {
  const { timeZone, now } = useMessages();
  const { notify, openRecord } = useShell();
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null);
  const { leave, dialog } = useLeaveChannel();
  const live = c.archivedAt === null;
  const named = c.kind === "open" || c.kind === "private";
  const saved = () => router.refresh();
  const copyLink = () =>
    void navigator.clipboard
      ?.writeText(`${location.origin}/messages/${c.id}`)
      .then(() => notify("Link copied"))
      .catch(() => notify("The link couldn’t be copied.", { tone: "danger" }));
  return (
    <>
      <dl className="px-5 py-1">
        <Fact name="Name" onEdit={c.manages && named && live ? () => setEditing("name") : undefined}>
          {c.title}
        </Fact>
        <Fact name="Topic" onEdit={c.canPost ? () => setEditing("topic") : undefined}>
          {c.topic}
        </Fact>
        <Fact name="What it’s for" onEdit={c.manages && live ? () => setEditing("description") : undefined}>
          {c.description}
        </Fact>
        {c.record ? (
          <Fact name={c.record.kind === "matter" ? "Matter" : "Client"}>
            <button
              type="button"
              onClick={() => openRecord({ kind: c.record!.kind, id: c.record!.id, label: c.record!.label })}
              className="inline-flex max-w-full items-center gap-1.5 rounded-sm text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {c.record.kind === "matter" ? <Briefcase aria-hidden className="size-4 shrink-0" /> : <Building2 aria-hidden className="size-4 shrink-0" />}
              <span className="truncate">{c.record.label}</span>
            </button>
          </Fact>
        ) : null}
        <Fact name="Who can read it">
          {c.kind === "private" ? "The people in it" : c.record ? `Everyone who can open the ${c.record.kind}` : "Everyone in the firm"}
        </Fact>
        <Fact name="Created">
          {dividerLabel(c.createdAt, now, timeZone)}
          {c.createdBy ? `, by ${c.createdBy === "You" ? "you" : c.createdBy}` : ""}
        </Fact>
        {c.limit && !c.hold ? <Fact name="How long it’s kept">Messages are deleted after {daysText(c.limit.days)}</Fact> : null}
      </dl>
      <div className="flex flex-wrap gap-2 px-5 pt-3 pb-5">
        <Button size="sm" onClick={copyLink}>
          <Link2 aria-hidden />
          Copy link
        </Button>
        {c.joined && c.kind !== "general" ? (
          <Button size="sm" variant="danger" onClick={() => void leave({ id: c.id, kind: c.kind, title: c.title, alone: c.memberCount < 2 })}>
            <LogOut aria-hidden />
            Leave channel
          </Button>
        ) : null}
      </div>
      {editing === "name" ? (
        <TextDialog title="Rename the channel" label="Name" value={c.name ?? ""} max={80} required hint={nameHint} save={(text) => renameChannel(c.id, text)} onSaved={saved} onClose={() => setEditing(null)} />
      ) : null}
      {editing === "topic" ? <TopicDialog channel={c} onClose={() => setEditing(null)} /> : null}
      {editing === "description" ? (
        <TextDialog title="What it’s for" description="It stands at the top of the channel, and in the list of channels." label="What it’s for" value={c.description ?? ""} max={250} lines save={(text) => describeChannel(c.id, text)} onSaved={saved} onClose={() => setEditing(null)} />
      ) : null}
      {dialog}
    </>
  );
}

function Fact({ name, onEdit, children }: { name: string; onEdit?: () => void; children: React.ReactNode }) {
  if (!children && !onEdit) return null;
  return (
    <div className="border-b border-line py-3">
      <dt className="flex items-center gap-2 text-sm font-medium text-muted">
        {name}
        {onEdit ? (
          <Button variant="link" size="sm" className="ml-auto" onClick={onEdit}>
            {children ? "Edit" : "Add"}
            <span className="sr-only"> {name.toLowerCase()}</span>
          </Button>
        ) : null}
      </dt>
      {children ? <dd className="mt-0.5 text-[15px] whitespace-pre-line text-ink [overflow-wrap:anywhere]">{children}</dd> : null}
    </div>
  );
}

/** The topic, which anyone who may post can set; a line in the channel says who did. */
export function TopicDialog({ channel, onClose, onCloseAutoFocus }: { channel: Pick<ChannelView, "id" | "title" | "topic">; onClose: () => void; onCloseAutoFocus?: (e: Event) => void }) {
  const router = useRouter();
  return (
    <TextDialog
      title="Edit topic"
      description={`What people should know about ${channel.title} right now.`}
      label="Topic"
      value={channel.topic ?? ""}
      max={250}
      save={(text) => setTopic(channel.id, text)}
      onSaved={() => router.refresh()}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  );
}

function Members({ channel: c }: { channel: ChannelView }) {
  const { notify } = useShell();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ChannelPerson | null>(null);
  // Read again when someone comes or goes.
  const { state, again } = useLoad(peopleIn, c.id, c.members.map((m) => m.id).join());
  const add = useRef<HTMLButtonElement>(null);
  if (!state?.ok) return <Wait state={state} again={again} />;
  const manage = async (p: ChannelPerson) => {
    const r = await setManager(c.id, p.id, !p.manager).catch(offline("Nothing changed."));
    if (!r.ok) return notify(r.error, { tone: "danger" });
    notify(p.manager ? `${p.label} doesn’t manage ${c.title} anymore` : `${p.label} manages ${c.title} too`);
    again();
    router.refresh();
  };
  return (
    <div className="py-3">
      {!c.archivedAt && !c.onlyView && (c.joined || c.manages) && (c.record || c.kind === "open" || c.kind === "private") ? (
        <div className="px-5 pb-2">
          <Button ref={add} size="sm" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden />
            Add people
          </Button>
        </div>
      ) : null}
      <ul aria-label={`People in ${c.title}`}>
        {state.data.members.map((p) => (
          <Member key={p.id} person={p} channel={c} onManage={() => void manage(p)} onRemove={() => setRemoving(p)} />
        ))}
      </ul>
      {adding ? <AddPeople channel={c} onClose={() => setAdding(false)} onAdded={again} onCloseAutoFocus={(e) => (e.preventDefault(), add.current?.focus())} /> : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${removing.label}?`}
          description={c.kind === "private" ? `They won’t be able to read ${c.title} anymore. What they wrote stays.` : `They won’t have ${c.title} in their sidebar anymore. What they wrote stays.`}
          action="Remove"
          danger
          run={() => removePerson(c.id, removing.id)}
          onDone={() => {
            again();
            router.refresh();
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}

function Member({ person: p, channel: c, onManage, onRemove }: { person: ChannelPerson; channel: ChannelView; onManage: () => void; onRemove: () => void }) {
  const { me } = useMessages();
  const { state, emoji, text } = usePersonState(p.id);
  const made = c.kind === "open" || c.kind === "private";
  return (
    <li className="flex min-h-11 items-center gap-2 px-5 hover:bg-surface">
      <PersonCard id={p.id} name={p.label}>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Avatar name={p.label} size="md" />
          <span className="truncate text-[15px] font-medium text-ink">{p.label}</span>
          {p.id === me.id ? <span className="shrink-0 text-sm text-muted">you</span> : <PresenceDot state={state} />}
          {p.id === me.id ? null : <span className="sr-only">{state}</span>}
          {emoji ? (
            <span title={text ?? undefined} className="shrink-0 text-sm">
              {emoji}
            </span>
          ) : null}
          {p.hint ? <span className="truncate text-sm text-muted">{p.hint}</span> : null}
        </button>
      </PersonCard>
      {p.manager && made ? <span className="shrink-0 text-xs text-muted">Manager</span> : null}
      {c.manages && !c.archivedAt && c.kind !== "general" && p.id !== me.id ? (
        <Menu>
          <MenuTrigger asChild>
            <button type="button" aria-label={`More for ${p.label}`} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-icon outline-none hover:bg-surface-strong hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
              <MoreHorizontal aria-hidden className="size-4" />
            </button>
          </MenuTrigger>
          <MenuContent align="end">
            {made ? <MenuItem onSelect={onManage}>{p.manager ? "Remove as a manager" : "Make a manager"}</MenuItem> : null}
            <MenuItem destructive onSelect={onRemove}>
              Remove from the channel
            </MenuItem>
          </MenuContent>
        </Menu>
      ) : null}
    </li>
  );
}

function Settings({ channel: c, usual, sections }: Pick<ChannelDetailsProps, "channel" | "usual" | "sections">) {
  const { notify } = useShell();
  const router = useRouter();
  const id = useId();
  const [asking, setAsking] = useState<"private" | "archive" | null>(null);
  const [joining, setJoining] = useState(false);
  const made = c.kind === "open" || c.kind === "private";
  const sooner = c.privateLimit !== null && c.privateLimit < (c.limit?.days ?? Infinity) ? ` Messages in private channels are deleted after ${daysText(c.privateLimit)}, and that starts here a day from now.` : "";
  const run = async (write: () => Promise<Result<unknown>>, done: string) => {
    const r = await write().catch(offline("Nothing changed."));
    if (r.ok) router.refresh();
    notify(r.ok ? done : r.error, r.ok ? undefined : { tone: "danger" });
  };
  const questions: Record<NonNullable<typeof asking>, Pick<ConfirmDialogProps, "title" | "description" | "action" | "run" | "danger">> = {
    private: {
      title: `Make ${c.title} private?`,
      description: `From now on only the people in it can find it and read it, from the start. It can’t be made public again.${sooner}`,
      action: "Make private",
      run: () => makePrivate(c.id),
    },
    archive: {
      title: `Archive ${c.title}?`,
      description: "No one can post in it, and it leaves everyone’s sidebar. What’s in it stays, and can be found. You can unarchive it.",
      action: "Archive channel",
      danger: true,
      run: () => archiveChannel(c.id, true),
    },
  };
  return (
    <div className="flex flex-col gap-5 px-5 py-4">
      {c.mine ? (
        <Mine channel={c} mine={c.mine} usual={usual} sections={sections} />
      ) : (
        <div className="flex flex-col items-start gap-2 text-sm text-muted">
          {c.archivedAt
            ? "It’s archived, so it doesn’t notify anyone."
            : c.onlyView
              ? lookOnly(c.onlyView, "join it")
              : "Join the channel to have it in your sidebar, and to choose when it notifies you."}
          {c.archivedAt || c.onlyView ? null : (
            <Button
              size="sm"
              loading={joining}
              onClick={() => {
                setJoining(true);
                void run(() => joinChannel(c.id), `You joined ${c.title}`).then(() => setJoining(false));
              }}
            >
              Join channel
            </Button>
          )}
        </div>
      )}
      {c.manages && made ? (
        <section aria-labelledby={`${id}-manage`} className="border-t border-line pt-4">
          <h3 id={`${id}-manage`} className="text-sm font-medium text-ink">
            Manage channel
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {c.kind === "open" && !c.archivedAt ? (
              <Button size="sm" onClick={() => setAsking("private")}>
                <Lock aria-hidden />
                Make private
              </Button>
            ) : null}
            {c.archivedAt ? (
              <Button size="sm" onClick={() => void run(() => archiveChannel(c.id, false), `${c.title} is open again`)}>
                <ArchiveRestore aria-hidden />
                Unarchive channel
              </Button>
            ) : (
              <Button size="sm" variant="danger" onClick={() => setAsking("archive")}>
                <Archive aria-hidden />
                Archive channel
              </Button>
            )}
          </div>
        </section>
      ) : null}
      {asking ? <ConfirmDialog {...questions[asking]} onDone={() => router.refresh()} onClose={() => setAsking(null)} /> : null}
    </div>
  );
}

const USUAL = "usual";
const OUTSIDE = "outside";

/** What you set for a conversation you're in. The sidebar's menu has the same. */
function Mine({ channel: c, mine, usual, sections }: { channel: ChannelView; mine: NonNullable<ChannelView["mine"]>; usual: NotifyLevel; sections: ChannelDetailsProps["sections"] }) {
  const router = useRouter();
  const id = useId();
  const direct = isDirect(c.kind);
  const [level, chooseLevel] = useChosen<string>(mine.notify ?? USUAL);
  const [muted, chooseMuted] = useChosen(mine.muted);
  const [section, chooseSection] = useChosen<string>(mine.sectionId ?? OUTSIDE);
  const refresh = (saved: boolean) => void (saved && router.refresh());
  return (
    <>
      <section aria-labelledby={`${id}-notify`}>
        <h3 id={`${id}-notify`} className="mb-2 text-sm font-medium text-ink">
          Notify me about
        </h3>
        <Radios
          aria-label="Notify me about"
          value={level}
          onValueChange={(v) => void chooseLevel(v, () => setNotify(c.id, v === USUAL ? null : (v as NotifyLevel))).then(refresh)}
          options={[{ value: USUAL, label: "Default", hint: `${usualLevel(usual, direct)}, as in your preferences` }, ...(["all", "mentions", "nothing"] as const).map((l) => ({ value: l, label: LEVELS[l] }))]}
        />
      </section>
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-ink">Mute</span>
          <span className="block text-xs text-muted">It’s dimmed in the sidebar and doesn’t notify you. You still see when someone mentions you.</span>
        </span>
        <Switch checked={muted} onCheckedChange={(on) => void chooseMuted(on, () => setMuted(c.id, on)).then(refresh)} />
      </label>
      {sections.length ? (
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium text-ink">Section in the sidebar</span>
          <div className="w-44 shrink-0">
            <Select
              aria-label="Section in the sidebar"
              value={section}
              onValueChange={(v) => void chooseSection(v, () => placeConversation(c.id, v === OUTSIDE ? null : v)).then(refresh)}
              options={[{ value: OUTSIDE, label: direct ? "Direct messages" : "Channels" }, ...sections.map((s) => ({ value: s.id, label: s.name }))]}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
