"use client";

import { X } from "lucide-react";
import { useRef } from "react";
import { IconButton } from "@/components/ui";
import type { Named } from "@/server/calendar/week";
import { PersonSearch } from "./person-search";

/**
 * Meet with (M2, Slice 4a), as Google Calendar's: colleagues found by name show their calendars over yours, and the
 * next event made on the week starts with them as guests. Each stays, as a chip, until it's cleared.
 */
export function MeetWith({ members, meeting, onPick, onRemove }: { members: Named[]; meeting: Named[]; onPick: (member: Named) => void; onRemove: (member: Named) => void }) {
  const box = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-2 px-0.5">
      <PersonSearch inputRef={box} members={members} exclude={new Set(meeting.map((m) => m.id))} onPick={onPick} label="Meet with" placeholder="Meet with…" />
      {meeting.length ? (
        <div className="grid gap-1">
          <span className="pl-1.5 text-xs text-muted">Meeting with</span>
          <ul aria-label="Meeting with" className="flex flex-wrap gap-1.5">
            {meeting.map((m) => (
              <li key={m.id} className="inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-line bg-card pr-0.5 pl-2.5 text-sm text-ink">
                <span className="truncate">{m.name}</span>
                <IconButton
                  label={`Stop meeting with ${m.name}`}
                  size="sm"
                  className="size-6 rounded-full"
                  onClick={() => {
                    onRemove(m);
                    box.current?.focus();
                  }}
                >
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
