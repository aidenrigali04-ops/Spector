import { matterAccessOn } from "@/server/access";
import { asViewer } from "@/server/sql";
import { MatterAccessView } from "./matter-access-view";

/** A matter's shares and waiting requests, on its file page. Nothing shows for someone with nothing to see. */
export async function MatterAccess({ matterId }: { matterId: string }) {
  const loaded = await asViewer(async (q, viewer) => {
    const access = await matterAccessOn(q, matterId, viewer.firm.id);
    return access ? { access, timeZone: viewer.firm.timezone } : null;
  }).catch((err: unknown) => {
    console.error("[spector] Couldn't load a matter's shares:", err);
    return null;
  });
  if (!loaded) return null;
  const { access, timeZone } = loaded;
  if (!access.canDecide && access.shares.length === 0) return null;
  return <MatterAccessView matterId={matterId} access={access} timeZone={timeZone} />;
}
