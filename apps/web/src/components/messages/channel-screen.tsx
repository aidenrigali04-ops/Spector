"use client";

import { useRouter } from "next/navigation";
import { Tabs as RadixTabs } from "radix-ui";
import { useMemo, useState } from "react";
import { TabPanel, Tabs } from "@/components/ui";
import { ChannelHeader } from "./channel-header";
import { FilesPanel, PinsPanel } from "./channel-panels";
import { Conversation, type ConversationProps } from "./conversation";

type Tab = "messages" | "files" | "pins";

/**
 * A conversation as it's opened. A fresh visit (the sidebar, a link: a new bfcacheId) starts over from its newest
 * messages, with the New line above the first unread one, and so does a link to another of its messages. Back and
 * Forward find it as it was left, unless the page refreshed since (the sidebar does for each new message): that's a
 * fresh visit too.
 */
export function ChannelScreen(props: ConversationProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={`${bfcacheId}:${props.target ?? ""}`} {...props} />;
}

/** Its header, and Messages, Files and Pins. The messages stay in place under the other tabs. */
function Screen(props: ConversationProps) {
  const [tab, setTab] = useState<Tab>("messages");
  const [again, setAgain] = useState(0);
  // A link to the message this page is already at changes nothing in the address, so it's shown again from here.
  const onGo = (id: string) => {
    if (id !== props.target) return;
    setTab("messages");
    setAgain((n) => n + 1);
  };
  const now = useMemo(() => new Date(props.now), [props.now]);
  const panel = { channelId: props.channel.id, me: props.me.id, timeZone: props.timeZone, now };
  return (
    <>
      <ChannelHeader channel={props.channel} />
      <Tabs<Tab>
        aria-label="Conversation views"
        value={tab}
        onValueChange={setTab}
        className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-4"
        tabs={[
          { value: "messages", label: "Messages" },
          { value: "files", label: "Files" },
          { value: "pins", label: "Pins" },
        ]}
      >
        <RadixTabs.Content forceMount value="messages" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none data-[state=inactive]:hidden">
          <Conversation {...props} again={again} shown={tab === "messages"} onShow={() => setTab("messages")} />
        </RadixTabs.Content>
        <TabPanel value="files" className="flex min-h-0 flex-1 flex-col">
          <FilesPanel {...panel} />
        </TabPanel>
        <TabPanel value="pins" className="flex min-h-0 flex-1 flex-col">
          <PinsPanel {...panel} onGo={onGo} />
        </TabPanel>
      </Tabs>
    </>
  );
}
