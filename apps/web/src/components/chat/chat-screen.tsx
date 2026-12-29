import { notFound } from "next/navigation";
import { connection } from "next/server";
import { buildChatContext, chatAgreement, chatDocument, getConversation, getMatter, isUuid } from "@spector/db";
import { MemberProvider } from "@/components/shell/member";
import { VisitorPrompt } from "@/components/shell/signed-in";
import { chatOn } from "@/lib/chat-server";
import { navFeatures } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { errorSummary } from "@/lib/error-summary";
import { currentMember } from "@/lib/member";
import { pagesNow } from "@/lib/record-readings-server";
import { viewOnly } from "@/server/crm/view-only";
import { ChatThread } from "./chat-thread";

/**
 * Request-time: chat must be on, then a member (a visitor gets the sign-in prompt), then the chat as this member may read it. An unknown id,
 * another member's unshared chat and a chat on a matter behind a wall all read the same: not found. A chat
 * shared with the member opens read-only. `home`: where a new chat starts, when that isn't Home (Messages).
 */
export async function ChatScreen({ id: asked, home }: { id: Promise<string>; home?: string }) {
  await connection();
  const env = process.env;
  if (!chatOn(env)) notFound();
  // A visitor sees the sign-in prompt, decided before any read, so an id reveals nothing.
  const member = await currentMember();
  if (!member) return <VisitorPrompt area="Chats" env={env} />;
  const id = await asked;
  if (!isUuid(id)) notFound();
  const db = await firmDbFromEnv(env);
  if (!db) notFound();
  const chat = await getConversation(db, member, id);
  if (!chat) notFound();
  // The matter's context and the chat's stored document (by name only: its file reference never leaves the
  // server) don't depend on each other, so they load together.
  // A chat shared with the member is read-only: no matter context or stored document is read for it.
  // The matter's client, for "Add to client" (a shared chat offers it too); null when the member can't read the matter.
  const [[context, stored], matterRow, looks, pages, agreement] = await Promise.all([
    chat.owned
      ? Promise.all([chat.matterId ? buildChatContext(db, member, id, []) : null, chatDocument(db, member, id)])
      : ([null, null] as const),
    chat.matterId ? getMatter(db, member, chat.matterId) : null,
    chat.matterId ? viewOnly("matter", chat.matterId) : null,
    // The record pages the stored answers quote from, as they read now (D, Slice 3).
    pagesNow(db, member, chat.messages.filter((m) => m.role === "assistant").map((m) => m.content)),
    // Only a link: a chat opens without it (the database can be a deploy behind the code for a few minutes).
    chatAgreement(db, member, id).catch((err: unknown) => {
      console.error("[spector] Could not read a chat's agreement", errorSummary(err));
      return null;
    }),
  ]);
  const { name, role, firmName } = member;
  return (
    <MemberProvider member={{ name, role, firmName }}>
      {/* Keyed by chat: nothing held in the thread (an attached document, a draft) carries into another chat. */}
      <ChatThread
        key={id}
        chatId={id}
        title={chat.title}
        messages={chat.messages.map((m) =>
          m.role === "user"
            ? { id: m.id, role: m.role, content: m.content }
            : { id: m.id, role: m.role, content: m.content },
        )}
        matter={
          chat.matterId && chat.matterName ? { id: chat.matterId, name: chat.matterName } : null
        }
        client={
          matterRow
            ? { id: matterRow.clientId, name: matterRow.clientName }
            : chat.clientId && chat.clientName
              ? { id: chat.clientId, name: chat.clientName }
              : null
        }
        clientChat={chat.clientId !== null}
        viewOnly={looks !== null}
        agreement={agreement}
        storedDocument={stored ? { name: stored.name } : null}
        {...(pages === undefined ? {} : { pages })}
        filedChecks={context?.checks.length ?? 0}
        summary={chat.summary}
        summaryThrough={chat.summaryThrough}
        nav={navFeatures(env)}
        home={home}
        menu={{ owned: chat.owned, sharedBy: chat.sharedBy, pinned: chat.pinned, archived: chat.archived }}
      />
    </MemberProvider>
  );
}
