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
  return <ChannelsScreen initial={await findChannels({ words: "", show: "all", after: null })} />;
}
