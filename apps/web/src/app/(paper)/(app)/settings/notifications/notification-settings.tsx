"use client";

import { useId, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Switch } from "@/components/ui";
import type { NotificationPreferences } from "@/server/notifications";
import { savePreference } from "./actions";

/*
 * Settings, Notifications, as Slack's and HubSpot's: what the rail tells this person about, each kind
 * saved as it's flipped. A switch the database didn't take goes back, with a message.
 */

type Kind = keyof NotificationPreferences;

const KINDS: { kind: Kind; label: string; description: string }[] = [
  { kind: "mentions", label: "Mentions", description: "Someone @mentions you in a note, a call or a meeting." },
  {
    kind: "assignments",
    label: "Assignments",
    description: "You're made responsible for a client or the lead on a matter, added to a matter's team, given access to a matter, asked to cover for a colleague, given a task or a check on a matter's closing, asked to sign or approve an agreement, asked to approve a package before it leaves the firm, or invited to an event. Or a lawyer decides on something you asked them to approve, a guest answers your invitation, a client answers something you asked for in the portal, someone asks for access to a matter you lead, a client's bank disputes a payment on one or decides on it (billing hears of every matter's), your own request for access is answered, or a colleague is set to cover for you.",
  },
  {
    kind: "agreements",
    label: "Agreements",
    description: "Everyone has signed an agreement you own, sent or sign, someone declines it, or it expires first.",
  },
  {
    kind: "requests",
    label: "New leads and requests",
    description: "Someone sends your firm's intake form, or books a consultation from it: owners, admins and the attorney who takes consultations hear. Or someone asks you for a consultation on your page or invites you to interview, or a student answers your invitation.",
  },
  {
    kind: "follows",
    label: "Records you follow",
    description: "Someone logs a note, a call or a meeting on a client, person or matter you follow, or moves a matter you follow to a new stage.",
  },
];

export function NotificationSettings({ initial }: { initial: NotificationPreferences }) {
  const { notify } = useShell();
  const id = useId();
  const [prefs, setPrefs] = useState(initial);

  const save = async (kind: Kind, on: boolean) => {
    setPrefs((p) => ({ ...p, [kind]: on }));
    const done = await savePreference({ kind, on }).catch(() => ({ ok: false }));
    if (!done.ok) {
      setPrefs((p) => ({ ...p, [kind]: !on }));
      notify("Couldn't save that. Try again.");
    }
  };

  return (
    <>
      <ul className="divide-y divide-line rounded-lg border border-line bg-card">
        {KINDS.map(({ kind, label, description }) => (
          <li key={kind} className="flex items-start justify-between gap-6 px-4 py-3.5">
            <div className="min-w-0">
              <p id={`${id}-${kind}`} className="text-sm font-medium text-ink">
                {label}
              </p>
              <p id={`${id}-${kind}-about`} className="mt-0.5 max-w-[60ch] text-sm text-muted">
                {description}
              </p>
            </div>
            <Switch
              className="mt-0.5"
              aria-labelledby={`${id}-${kind}`}
              aria-describedby={`${id}-${kind}-about`}
              checked={prefs[kind]}
              onCheckedChange={(on) => void save(kind, on)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">Notifications show in the rail, under Search. You never hear about your own changes.</p>
    </>
  );
}
