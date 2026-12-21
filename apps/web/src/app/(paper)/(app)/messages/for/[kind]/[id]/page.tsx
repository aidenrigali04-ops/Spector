import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { recordChannel } from "@/server/messages/channel";

/** A client's or matter's Open channel: finds the record's channel and goes there. A record you may not open has none. */
export default function RecordChannelPage({ params }: PageProps<"/messages/for/[kind]/[id]">) {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <Go params={params} />
    </Suspense>
  );
}

async function Go({ params }: { params: PageProps<"/messages/for/[kind]/[id]">["params"] }): Promise<null> {
  const { kind, id } = await params;
  if ((kind !== "client" && kind !== "matter") || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const channel = await recordChannel(kind, id);
  if (!channel) notFound();
  redirect(`/messages/${channel}`);
  return null;
}
