import { redirect, unstable_rethrow } from "next/navigation";
import { firmSetup } from "@/server/firm-setup";
import { getViewerOrNull } from "@/server/viewer";
import { SetupChecklist } from "./setup-checklist";

/**
 * Home's part in the guided setup (Phase 1, Slice 3). A firm's owner who has never opened setup is sent there once;
 * after that, owners and admins see the checklist under the composer while a step is left and it isn't hidden.
 * A visitor, another role or a personal workspace sees nothing, and a setup that can't be read never blocks Home.
 */
export async function HomeSetup() {
  const viewer = await getViewerOrNull();
  if (!viewer) return null;
  let setup: Awaited<ReturnType<typeof firmSetup>>;
  try {
    setup = await firmSetup();
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't read the firm's setup for Home", error);
    return null;
  }
  if (!setup.canSetUp) return null;
  if (setup.isOwner && !setup.started) redirect("/setup");
  if (setup.hidden || setup.progress.complete) return null;
  return <SetupChecklist firmName={setup.firmName} progress={setup.progress} />;
}
