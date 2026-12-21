"use client";

import { calendarPrefs, type CalendarPrefs } from "@spector/core";
import { createContext, useContext, type ReactNode } from "react";

/*
 * M2 Calendar, slice 5c: the person's week start, clock and second zone, for every part of the calendar that draws
 * days or times. The zone itself still comes down as each view's `timeZone`: the server picked it (theirs, or the
 * firm's) when it read the days.
 */

const Prefs = createContext<CalendarPrefs>(calendarPrefs(null, "UTC"));

export function CalendarPrefsProvider({ prefs, children }: { prefs: CalendarPrefs; children: ReactNode }) {
  return <Prefs.Provider value={prefs}>{children}</Prefs.Provider>;
}

export function useCalendarPrefs(): CalendarPrefs {
  return useContext(Prefs);
}
