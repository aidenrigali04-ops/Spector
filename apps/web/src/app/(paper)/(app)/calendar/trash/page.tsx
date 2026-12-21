import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { CalendarTrash, CalendarTrashCrumbs, CalendarTrashLoadError, CalendarTrashSkeleton } from "@/components/calendar/calendar-trash";
import { RecordIndex } from "@/components/crm/record-index";
import { deletedEvents, type TrashEvent } from "@/server/calendar/event";
import { CalendarPrefsProvider } from "@/components/calendar/prefs";
import { calendarPreferences } from "@/server/calendar/preferences";

export const metadata: Metadata = { title: "Calendar trash" };

/** Calendar's trash: your events deleted in the last 30 days, each with Restore. The frame shows at once. */
export default function CalendarTrashPage() {
  return (
    <RecordIndex logo={<ProductLogo product="calendar" size={28} />} title="Trash">
      <CalendarTrashCrumbs />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-4 pt-1 text-sm text-muted md:px-6">
          Events you deleted in the last 30 days. Restoring one puts it back on your calendar; after 30 days it&apos;s gone for good.
        </p>
        <Suspense fallback={<CalendarTrashSkeleton />}>
          <TrashLoader />
        </Suspense>
      </div>
    </RecordIndex>
  );
}

async function TrashLoader() {
  let loaded: [TrashEvent[], Awaited<ReturnType<typeof calendarPreferences>>];
  try {
    loaded = await Promise.all([deletedEvents(), calendarPreferences()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't load the calendar trash", error);
    return <CalendarTrashLoadError />;
  }
  const [events, prefs] = loaded;
  return (
    <CalendarPrefsProvider prefs={prefs}>
      <CalendarTrash events={events} now={new Date().toISOString()} timeZone={prefs.timeZone} />
    </CalendarPrefsProvider>
  );
}
