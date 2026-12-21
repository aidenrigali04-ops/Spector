"use client";

import { nextHalfHour } from "@spector/core/meetings";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createMeeting } from "@/app/(paper)/(app)/meetings/actions";
import { MeetingForm } from "./meeting-form";

/** The New meeting page: the form, starting at the next half hour, and on to the meeting once it's made. */
export function NewMeeting({ now, timeZone }: { now: string; timeZone: string }) {
  const router = useRouter();
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[640px] px-4 pt-4 pb-16 md:px-8">
        <Link href="/meetings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft aria-hidden className="size-4" />
          Meetings
        </Link>
        <h1 className="mt-4 mb-5 text-xl font-semibold text-ink">New meeting</h1>
        <MeetingForm
          submitLabel="Create meeting"
          draft={{ title: "", ...nextHalfHour(new Date(now), timeZone), timeZone, matter: null, client: null }}
          onCancel={() => router.push("/meetings")}
          onSave={async (input) => {
            const r = await createMeeting(input);
            if (r.ok) {
              router.push(`/meetings/${r.id}`);
              return { ok: true };
            }
            return r;
          }}
        />
      </div>
    </div>
  );
}
