import { listCovers, movableTasks } from "@spector/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { firmDbFromEnv } from "@/lib/db";
import { asViewer, rows } from "@/server/sql";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";
import { COVER_COPY as COPY } from "./cover-copy";
import { CoverBoard } from "./cover-ui";

export const metadata: Metadata = { title: "Cover" };

export default function CoverPage() {
  return (
    <>
      <SettingsHeader title={COPY.title}>{COPY.intro}</SettingsHeader>
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Board />
      </Suspense>
    </>
  );
}

async function Board() {
  const viewer = await getViewer();
  const db = await firmDbFromEnv();
  if (!db) return <p className="text-sm text-muted">{COPY.unavailable}</p>;
  const actor = { userId: viewer.id, firmId: viewer.firm.id };
  const [covers, movable, team] = await Promise.all([
    listCovers(db, actor),
    movableTasks(db, actor),
    asViewer((q) =>
      rows<{ user_id: string; name: string; invited: boolean }>(q, "select user_id, name, invited from public.firm_team($1)", [viewer.firm.id]),
    ),
  ]);
  const people = team.filter((p) => !p.invited).map((p) => ({ id: p.user_id, name: p.name }));
  return (
    <CoverBoard
      covers={covers}
      movable={movable}
      people={people}
      viewerId={viewer.id}
      canGrantForOthers={administers(viewer.role)}
      timeZone={viewer.firm.timezone}
    />
  );
}
