import type { Metadata } from "next";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { MessageScreen } from "@/components/shell/page-frame";
import { membersOnly } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Chat not found" };

/** `/chats/<id>` for a chat that doesn't exist or that this member can't read: the two read the same. */
export default function ChatNotFound() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {membersOnly(<MessageScreen title="This chat wasn't found" line="Chats are seen only by the person who started them." nav={navFeatures(process.env)} history />, "Chats")}
    </>
  );
}
