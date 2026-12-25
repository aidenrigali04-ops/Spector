import { connection } from "next/server";
import { messageFileStore } from "@/lib/message-file-storage";
import { row, tryAsMember } from "@/server/sql";
import { getViewerOrNull } from "@/server/viewer";

/**
 * Opens a message attachment: reads its row as the viewer (row-level security through private.can_read_channel, so
 * someone removed from the conversation gets nothing), then redirects to a short-lived signed link. `?download=1`
 * downloads instead of showing an image or PDF in place.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/;

export async function GET(request: Request, ctx: RouteContext<"/api/messages/files/[id]">) {
  await connection();
  const { id } = await ctx.params;
  const viewer = await getViewerOrNull();
  if (!viewer || !UUID.test(id)) return new Response("Not found", { status: 404 });
  const r = await tryAsMember(viewer.id, (q) =>
    row<{ path: string; name: string; mime: string }>(
      q,
      "select f.storage_path as path, f.name, f.mime from public.message_files f where f.id = $1 and f.workspace_id = $2",
      [id, viewer.firm.id],
    ),
  );
  const store = messageFileStore();
  if (r.error || !r.data || !store) return new Response("Not found", { status: 404 });
  const download = new URL(request.url).searchParams.get("download") === "1";
  const url = await store.signRead(r.data.path, 300, { name: r.data.name, mime: r.data.mime, inline: !download && INLINE.test(r.data.mime) }).catch(() => null);
  if (!url) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "private, no-store" } });
}
