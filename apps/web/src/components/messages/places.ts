/** Messages' own views, by the last part of their address. Anything else in Messages is a conversation, by its id. */
const VIEWS = ["home", "unreads", "threads", "dms", "activity", "later", "drafts", "search", "files", "channels", "people"];

/** The list of conversations as a page, on a phone. In a wide window it's the sidebar, there all the time. */
export const HOME = "/messages/home";

export const isView = (path: string): boolean => path === "/messages" || VIEWS.includes(path.split("/")[2] ?? "");

/** Your chats with Spector. Opened from the sidebar as a conversation is. */
export const SPECTOR = "/messages/spector";
export const spectorChat = (id: string): string => `${SPECTOR}/${encodeURIComponent(id)}`;
