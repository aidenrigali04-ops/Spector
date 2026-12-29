import Link from "next/link";
import { SPECTOR } from "@/components/messages/places";
import { SpectorBar } from "@/components/messages/spector-chat";
import { Button, EmptyState } from "@/components/ui";

/** A chat that doesn't exist or that this person can't read: the two read the same. */
export default function SpectorChatNotFound() {
  return (
    <SpectorBar>
      <EmptyState
        title="This chat wasn’t found"
        action={
          <Button asChild size="sm">
            <Link href={SPECTOR}>New chat</Link>
          </Button>
        }
      >
        Chats are seen only by the person who started them and the people they were shared with.
      </EmptyState>
    </SpectorBar>
  );
}
