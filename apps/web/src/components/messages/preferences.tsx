"use client";

import { pausedUntil, untilText, type NotifyLevel, type QuietHours, type SidebarSort } from "@spector/core/messages";
import { useId, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog, Input, Radios, Select, Switch, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MessagePrefs, Reading } from "@/server/messages/prefs";
import { mySettings, pauseNotifications, saveHours, savePrefs } from "@/server/messages/sidebar-actions";
import type { Result } from "@/server/messages/write";
import { askDesktop, useDesktop, type Desktop } from "./desktop";
import { useLive } from "./live";
import { useLoad, Wait } from "./use-load";
import { offline } from "./use-messages";

type Tab = "notifications" | "sidebar" | "reading" | "accessibility";

const TABS: { value: Tab; label: string }[] = [
  { value: "notifications", label: "Notifications" },
  { value: "sidebar", label: "Sidebar" },
  { value: "reading", label: "Mark as read" },
  { value: "accessibility", label: "Accessibility" },
];

const ABOUT: { value: NotifyLevel; label: string; hint?: string }[] = [
  { value: "all", label: "All new messages" },
  { value: "mentions", label: "Direct messages and mentions" },
  { value: "nothing", label: "Nothing", hint: "What’s new still shows in Messages." },
];
const SORTS: { value: SidebarSort; label: string; hint?: string }[] = [
  { value: "name", label: "By name" },
  { value: "recent", label: "Latest first", hint: "Those with the newest messages are at the top of their section." },
];
const READING: { value: Reading; label: string; hint: string }[] = [
  { value: "newest", label: "Start at the newest message, and mark it read", hint: "A line shows where the new messages begin." },
  { value: "left_off", label: "Start where I left off", hint: "It’s marked read when you come to the end." },
  { value: "newest_unread", label: "Start at the newest message, and leave it unread", hint: "Until you mark it read yourself." },
];

type Settings = Extract<Awaited<ReturnType<typeof mySettings>>, { ok: true }>["data"];

/** What you choose for Messages. Each choice is saved as it's made. */
export function Preferences({ timeZone, onClose, onCloseAutoFocus }: { timeZone: string; onClose: () => void; onCloseAutoFocus?: (e: Event) => void }) {
  const { state, again } = useLoad<Settings>(mySettings, "");
  const [tab, setTab] = useState<Tab>("notifications");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} onCloseAutoFocus={onCloseAutoFocus} title="Preferences" description="For Messages, and yours alone. They’re saved as you change them." width={560}>
      <Tabs<Tab> aria-label="Preferences" value={tab} onValueChange={setTab} tabs={TABS} className="flex h-[min(31rem,60dvh)] flex-col [&>[role=tablist]]:shrink-0 [&>[role=tablist]]:flex-wrap [&>[role=tablist]]:gap-y-0 max-md:[&>[role=tablist]]:gap-x-2">
        <TabPanel value={tab} className="scroll-quiet -mx-5 min-h-0 flex-1 overflow-y-auto px-5 pt-4">
          {state?.ok ? (
            <Choices tab={tab} start={state.data} timeZone={timeZone} />
          ) : (
            <div className="-mx-5">
              <Wait state={state} again={again} />
            </div>
          )}
        </TabPanel>
      </Tabs>
    </Dialog>
  );
}

/** The choices of the tab that's open. What's changed in one is still there after a look at another. */
function Choices({ tab, start, timeZone }: { tab: Tab; start: Settings; timeZone: string }) {
  const { notify } = useShell();
  const { reload } = useLive();
  const [prefs, setPrefs] = useState(start.prefs);
  const [quiet, setQuiet] = useState(start.quiet);
  /** Shows a choice at once, and takes it back when it couldn't be saved. */
  const save = async <T,>(set: (to: (now: T) => T) => void, to: Partial<T>, was: T, write: () => Promise<Result<unknown>>) => {
    set((now) => ({ ...now, ...to }));
    const r = await write().catch(offline("Nothing was saved."));
    if (r.ok) return reload();
    set((now) => ({ ...now, ...(Object.fromEntries(Object.keys(to).map((k) => [k, was[k as keyof T]])) as Partial<T>) }));
    notify(r.error, { tone: "danger" });
  };
  const choose = (to: Partial<MessagePrefs>) => void save(setPrefs, to, prefs, () => savePrefs(to));
  const keep = (hours: QuietHours | null) => void save(setQuiet, { hours }, quiet, () => saveHours(hours));
  const resume = () => void save(setQuiet, { until: null, awake: pausedUntil({ ...quiet, until: null, awake: null }, new Date(), timeZone) }, quiet, () => pauseNotifications(null));

  if (tab === "sidebar")
    return (
      <div className="flex flex-col gap-6">
        <Group title="Sort channels">{(id) => <Radios aria-label={id} value={prefs.sort} onValueChange={(v) => choose({ sort: v as SidebarSort })} options={SORTS} />}</Group>
        <Toggle label="Show unread conversations only" checked={prefs.unreadsOnly} onChange={(unreadsOnly) => choose({ unreadsOnly })}>
          The one you have open always shows.
        </Toggle>
      </div>
    );
  if (tab === "reading") return <Group title="When I open a conversation">{(id) => <Radios aria-label={id} value={prefs.reading} onValueChange={(v) => choose({ reading: v as Reading })} options={READING} />}</Group>;
  if (tab === "accessibility")
    return (
      <Toggle label="Read new messages out" checked={prefs.announce} onChange={(announce) => choose({ announce })}>
        A screen reader says each message as it comes in the conversation you have open.
      </Toggle>
    );
  const nothing = prefs.notify === "nothing";
  return (
    <div className="flex flex-col gap-6 pb-1">
      <Paused quiet={quiet} timeZone={timeZone} onResume={resume} />
      <Group title="Notify me about">{(id) => <Radios aria-label={id} value={prefs.notify} onValueChange={(v) => choose({ notify: v as NotifyLevel })} options={ABOUT} />}</Group>
      <Toggle label="Threads I follow" checked={prefs.threads && !nothing} disabled={nothing} onChange={(threads) => choose({ threads })}>
        Those you wrote in, or were mentioned in.
      </Toggle>
      <DesktopChoice />
      <Toggle label="Show who wrote, and what" checked={prefs.previews} onChange={(previews) => choose({ previews })}>
        Turn it off when others can see your screen. A notification then says only that there’s a new message.
      </Toggle>
      <Hours hours={quiet.hours} timeZone={timeZone} onChange={keep} />
    </div>
  );
}

function Group({ title, children }: { title: string; children: (label: string) => React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-2.5 text-sm font-medium text-ink">
        {title}
      </h3>
      {children(title)}
    </section>
  );
}

function Toggle({ label, checked, disabled = false, onChange, children }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <label className={cn("flex items-start justify-between gap-6", disabled ? "opacity-50" : "cursor-pointer")}>
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        <span className="block text-xs text-muted">{children}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

/** That notifications are paused now, and until when. */
function Paused({ quiet, timeZone, onResume }: { quiet: Settings["quiet"]; timeZone: string; onResume: () => void }) {
  const [now] = useState(() => new Date());
  const until = pausedUntil(quiet, now, timeZone);
  if (!until) return null;
  return (
    <p className="flex items-center justify-between gap-3 rounded-md bg-surface px-3 py-2 text-sm text-ink-2">
      Your notifications are paused {untilText(until, now, timeZone)}.
      <Button size="sm" onClick={onResume}>
        Resume
      </Button>
    </p>
  );
}

const IN_BROWSER: Record<Desktop, string> = {
  granted: "This browser shows them, while Spector is open in it.",
  default: "This browser hasn’t been asked yet whether Spector may show them.",
  denied: "This browser blocks them. Allow them for this site in its settings.",
  none: "This browser can’t show them.",
};

function DesktopChoice() {
  const state = useDesktop();
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <p className="text-sm font-medium text-ink">Desktop notifications</p>
        <p className="text-xs text-muted">{IN_BROWSER[state]}</p>
      </div>
      {state === "default" ? (
        <Button size="sm" onClick={() => void askDesktop()}>
          Turn on
        </Button>
      ) : null}
    </div>
  );
}

const DAYS: { value: QuietHours["days"] | "any"; label: string }[] = [
  { value: "any", label: "At any time" },
  { value: "every", label: "Every day" },
  { value: "weekdays", label: "On weekdays" },
];
const USUAL: QuietHours = { days: "weekdays", from: "08:00", to: "18:00" };

/** When you're notified, on the firm's clocks. */
function Hours({ hours, timeZone, onChange }: { hours: QuietHours | null; timeZone: string; onChange: (hours: QuietHours | null) => void }) {
  const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  const at = (which: "from" | "to", label: string) => (
    <div className="w-32">
      {/* A time that's half typed is empty: it waits. */}
      <Input type="time" aria-label={label} value={hours![which]} onChange={(e) => e.target.value && onChange({ ...hours!, [which]: e.target.value })} />
    </div>
  );
  return (
    <Group title="When to notify me">
      {(label) => (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <div className="w-40">
              <Select aria-label={label} value={hours?.days ?? "any"} onValueChange={(v) => onChange(v === "any" ? null : { ...(hours ?? USUAL), days: v as QuietHours["days"] })} options={DAYS} />
            </div>
            {hours ? (
              <>
                {at("from", "From")}
                to
                {at("to", "To")}
              </>
            ) : null}
          </div>
          {hours ? (
            <p className="mt-1.5 text-xs text-muted">
              {zone}
              {hours.to <= hours.from ? ", into the next day" : ""}. Outside these hours your notifications are paused, and colleagues see that.
            </p>
          ) : null}
        </>
      )}
    </Group>
  );
}
