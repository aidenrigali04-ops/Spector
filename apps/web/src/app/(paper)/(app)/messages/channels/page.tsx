import type { Metadata } from "next";
import { Suspense } from "react";
import { ChannelsScreen } from "@/components/messages/channels-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { findChannels } from "@/server/messages/channels";

export const metadata: Metadata = { title: "Channels" };

export default function ChannelsPage() {
  return (
    <Suspense fallback={<ViewFrame title="Channels" back busy />}>
      <Channels />
    </Suspense>
  );
}

async function Channels() {
  const initial = await findChannels({ words: "", show: "all", after: null });
  if (initial) return <ChannelsScreen initial={initial} />;
  return (
    <ViewFrame title="Channels" back>
      <p className="px-5 py-6 text-sm text-muted">The list of channels is on its way. Try again in a few minutes.</p>
    </ViewFrame>
  );
}
