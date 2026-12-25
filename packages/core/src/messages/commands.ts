import { isKnownEmoji } from "./emoji";
import { parseMarkup } from "./markup";
import { STATUS_PRESETS, statusClearsAt } from "./reminders";
import type { Typed } from "./types";
import { findWhen } from "./when";

export type CommandName = "remind" | "topic" | "invite" | "leave" | "mute" | "status" | "dnd";

export interface Command {
  name: CommandName;
  /** What goes after it. */
  after: string;
  about: string;
  /** Not in a direct message. */
  channelOnly?: boolean;
}

export const COMMANDS: readonly Command[] = [
  { name: "remind", after: "me to … tomorrow at 9", about: "Get a reminder" },
  { name: "topic", after: "text", about: "Set the channel’s topic", channelOnly: true },
  { name: "invite", after: "@name", about: "Add people to the channel", channelOnly: true },
  { name: "leave", after: "", about: "Leave the channel", channelOnly: true },
  { name: "mute", after: "", about: "Mute the conversation, or unmute it" },
  { name: "status", after: "🏛️ In court", about: "Set your status, or clear it" },
  { name: "dnd", after: "1 hour, until 5pm, or off", about: "Pause your notifications" },
];

/** The commands that begin as typed, for the list over the composer. Typed whole, there's nothing left to choose. */
export const commandsFor = (typed: string, direct: boolean): Command[] => COMMANDS.filter((c) => c.name.startsWith(typed.toLowerCase()) && c.name !== typed.toLowerCase() && !(direct && c.channelOnly));

/** What a command asks for. */
export type Ask =
  | { does: "remind"; text: string; at: string }
  | { does: "topic"; topic: string }
  | { does: "invite"; people: string[] }
  | { does: "leave" }
  | { does: "mute" }
  /** Neither an emoji nor text clears it. */
  | { does: "status"; emoji: string; text: string; clearsAt: string | null }
  /** Null stops pausing. */
  | { does: "pause"; until: string | null }
  /** Typed alone: what it changes, to change there. */
  | { does: "open"; what: "topic" | "invite" | "status" | "pause" }
  | { does: "explain"; why: string };

const FOR = new RegExp(String.raw`^\s*/(${COMMANDS.map((c) => c.name).join("|")})(?:\s+([\s\S]*))?$`, "i");

const explain = (why: string): Ask => ({ does: "explain", why });

/** Whether what's typed is a command with no place for a client, matter, document or event: @ doesn't offer them. */
export const namesNoRecords = (text: string): boolean => /^\s*\/(?:topic|status|invite)\s/i.test(text);

/** The record picked with @ in these words, if there's one. A message hides its name from those who can't open it; these don't. */
const pickedRecord = (words: string, typed: Typed) => typed.mentions.find((p) => p.kind && words.includes(`@${p.label}`));

/**
 * What the typed text asks for when it's a command, or null when it's a message. Only the seven words are commands:
 * lawyers begin lines with a slash ("/s/ Jane Doe"), and those are sent as they were typed.
 */
export function readCommand(typed: Typed, direct: boolean, now: Date, timeZone: string): Ask | null {
  const m = FOR.exec(typed.text);
  if (!m) return null;
  const name = m[1]!.toLowerCase() as CommandName;
  const rest = (m[2] ?? "").trim();
  if (direct && COMMANDS.find((c) => c.name === name)!.channelOnly) return explain(`“/${name}” is for channels.`);
  switch (name) {
    case "remind":
      return remind(rest, now, timeZone);
    case "topic": {
      const record = pickedRecord(rest, typed);
      if (record) return explain(`Take “@${record.label}” out. Everyone in the channel would read its name in the topic.`);
      return rest ? { does: "topic", topic: rest } : { does: "open", what: "topic" };
    }
    case "invite": {
      if (!rest) return { does: "open", what: "invite" };
      const people = mentioned(typed);
      return people.length ? { does: "invite", people } : explain("Type @ and choose who to add, like “/invite @Priya Shah”.");
    }
    // Said in a sentence of its own, neither is meant.
    case "leave":
      return rest ? explain("Nothing goes after “/leave”. It takes you out of this channel.") : { does: "leave" };
    case "mute":
      return rest ? explain("Nothing goes after “/mute”. It mutes this conversation until you unmute it.") : { does: "mute" };
    case "status": {
      const record = pickedRecord(rest, typed);
      return record ? explain(`Take “@${record.label}” out. The whole firm would read its name in your status.`) : status(rest, now, timeZone);
    }
    case "dnd":
      return pause(rest, now, timeZone);
  }
}

function remind(rest: string, now: Date, timeZone: string): Ask {
  if (!rest) return explain("Say what and when, like “/remind me to call the clerk tomorrow at 9”.");
  if (/^[@#]/.test(rest)) return explain("Reminders are only for you. To tell someone later, schedule a message to them.");
  const found = findWhen(rest.replace(/^me\s+/i, ""), now, timeZone);
  if (!found) return explain("Say when, like “tomorrow at 9” or “in 20 minutes”.");
  if (found === "past") return explain("That time has passed. Choose a later one.");
  if (found === "unclear") return explain("Say one exact time, first or last, like “/remind me tomorrow at 9 to call the clerk”. Reminders don’t repeat.");
  const text = found.rest.replace(/^(?:to|that|about)\s+/i, "").trim();
  return text ? { does: "remind", text, at: found.at } : explain("Say what to remind you of.");
}

function status(rest: string, now: Date, timeZone: string): Ask {
  if (!rest) return { does: "open", what: "status" };
  if (/^clear$/i.test(rest)) return { does: "status", emoji: "", text: "", clearsAt: null };
  const [first, ...others] = rest.split(/\s+/);
  if (isKnownEmoji(first!)) return { does: "status", emoji: first!, text: others.join(" "), clearsAt: null };
  // A usual one, for as long as it usually lasts.
  const preset = STATUS_PRESETS.find((p) => p.text.toLowerCase() === rest.toLowerCase());
  return preset ? { does: "status", emoji: preset.emoji, text: preset.text, clearsAt: statusClearsAt(preset.lasts, now, timeZone) } : { does: "status", emoji: "", text: rest, clearsAt: null };
}

function pause(rest: string, now: Date, timeZone: string): Ask {
  if (!rest) return { does: "open", what: "pause" };
  if (/^(?:off|resume)$/i.test(rest)) return { does: "pause", until: null };
  const time = rest.replace(/^(?:until|till)\s+/i, "").replace(/^(?:for\s+)?(?=(?:half\s+an|an?|\d+)\s*(?:min|hour|hr|day|week))/i, "in ");
  // "until 5pm", without the "at" a time alone has.
  const found = findWhen(/^\d{1,2}$/.test(time) ? `at ${time}` : time, now, timeZone);
  if (found === "past") return explain("That time has passed. Choose a later one.");
  return found && found !== "unclear" && !found.rest ? { does: "pause", until: found.at } : explain("Say for how long, like “/dnd 1 hour” or “/dnd until 5pm”. “/dnd off” stops it.");
}

/** Who's picked with @ in the text, each once. */
function mentioned(typed: Typed): string[] {
  const ids = new Set<string>();
  const walk = (node: unknown) => {
    const n = node as { type?: string; attrs?: { id?: string }; content?: unknown[] };
    if (n.type === "mention" && n.attrs?.id && n.attrs.id !== "here" && n.attrs.id !== "channel") ids.add(n.attrs.id);
    n.content?.forEach(walk);
  };
  walk(parseMarkup(typed.text, typed.mentions));
  return [...ids];
}
