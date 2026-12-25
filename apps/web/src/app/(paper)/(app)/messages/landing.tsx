import { cookies } from "next/headers";
import { LAST_CHANNEL_COOKIE, landingChannel } from "@/server/messages/channel";

/** The conversation you had open last, or #firm-general. */
export const lastConversation = async (): Promise<string | null> => landingChannel((await cookies()).get(LAST_CHANNEL_COOKIE)?.value);

export function NoConversations() {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center">
      <div>
        <h1 className="text-lg font-semibold text-ink">No conversations yet</h1>
        <p className="mt-1 text-sm text-muted">Messages is for firms. A personal workspace has no colleagues to talk to.</p>
      </div>
    </div>
  );
}
