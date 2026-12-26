/*
 * Standard emoji only (no custom ones), by Slack's shortcodes. A curated set of the ones people use at work, in
 * picker categories; the picker leads with your recent ones.
 */

export interface Emoji {
  code: string;
  char: string;
  category: EmojiCategory;
  /** Other words that find it. */
  also?: string;
}

export type EmojiCategory = "Smileys" | "People" | "Nature" | "Objects" | "Symbols";
export const EMOJI_CATEGORIES: readonly EmojiCategory[] = ["Smileys", "People", "Nature", "Objects", "Symbols"];

const RAW: [string, string, EmojiCategory, string?][] = [
  ["grinning", "😀", "Smileys", "happy smile"],
  ["smile", "😄", "Smileys", "happy"],
  ["joy", "😂", "Smileys", "laugh tears"],
  ["rofl", "🤣", "Smileys", "laugh"],
  ["slightly_smiling_face", "🙂", "Smileys", "smile"],
  ["wink", "😉", "Smileys"],
  ["blush", "😊", "Smileys", "happy"],
  ["innocent", "😇", "Smileys", "angel"],
  ["heart_eyes", "😍", "Smileys", "love"],
  ["star_struck", "🤩", "Smileys", "wow"],
  ["thinking_face", "🤔", "Smileys", "hmm think"],
  ["neutral_face", "😐", "Smileys"],
  ["expressionless", "😑", "Smileys"],
  ["face_with_rolling_eyes", "🙄", "Smileys", "eyeroll"],
  ["grimacing", "😬", "Smileys", "yikes"],
  ["relieved", "😌", "Smileys"],
  ["sleeping", "😴", "Smileys", "tired"],
  ["sunglasses", "😎", "Smileys", "cool"],
  ["nerd_face", "🤓", "Smileys"],
  ["confused", "😕", "Smileys"],
  ["worried", "😟", "Smileys"],
  ["open_mouth", "😮", "Smileys", "wow surprised"],
  ["astonished", "😲", "Smileys", "shocked"],
  ["flushed", "😳", "Smileys"],
  ["pleading_face", "🥺", "Smileys", "please"],
  ["cry", "😢", "Smileys", "sad"],
  ["sob", "😭", "Smileys", "sad cry"],
  ["scream", "😱", "Smileys", "fear"],
  ["sweat_smile", "😅", "Smileys", "phew"],
  ["sweat", "😓", "Smileys"],
  ["rage", "😡", "Smileys", "angry"],
  ["exploding_head", "🤯", "Smileys", "mind blown"],
  ["partying_face", "🥳", "Smileys", "party celebrate"],
  ["zipper_mouth_face", "🤐", "Smileys", "secret"],
  ["shushing_face", "🤫", "Smileys", "quiet"],
  ["saluting_face", "🫡", "Smileys", "salute yes"],
  ["melting_face", "🫠", "Smileys"],
  ["face_with_thermometer", "🤒", "Smileys", "sick ill"],
  ["+1", "👍", "People", "thumbsup yes agree like"],
  ["-1", "👎", "People", "thumbsdown no"],
  ["ok_hand", "👌", "People", "okay"],
  ["clap", "👏", "People", "applause"],
  ["raised_hands", "🙌", "People", "hooray"],
  ["pray", "🙏", "People", "thanks please"],
  ["wave", "👋", "People", "hello hi bye"],
  ["muscle", "💪", "People", "strong"],
  ["point_up", "☝️", "People"],
  ["point_right", "👉", "People"],
  ["eyes", "👀", "People", "look watching"],
  ["handshake", "🤝", "People", "deal agree"],
  ["crossed_fingers", "🤞", "People", "luck hope"],
  ["v", "✌️", "People", "peace"],
  ["writing_hand", "✍️", "People", "write sign"],
  ["raising_hand", "🙋", "People", "me question"],
  ["shrug", "🤷", "People", "dunno"],
  ["facepalm", "🤦", "People"],
  ["bow", "🙇", "People", "sorry thanks"],
  ["brain", "🧠", "People", "smart"],
  ["sunny", "☀️", "Nature", "sun weather"],
  ["cloud", "☁️", "Nature", "weather"],
  ["umbrella", "☔", "Nature", "rain"],
  ["snowflake", "❄️", "Nature", "cold winter"],
  ["zap", "⚡", "Nature", "lightning fast"],
  ["fire", "🔥", "Nature", "hot lit"],
  ["rainbow", "🌈", "Nature"],
  ["seedling", "🌱", "Nature", "grow new"],
  ["evergreen_tree", "🌲", "Nature", "tree"],
  ["palm_tree", "🌴", "Nature", "vacation holiday"],
  ["sunflower", "🌻", "Nature", "flower"],
  ["dog", "🐶", "Nature"],
  ["cat", "🐱", "Nature"],
  ["turtle", "🐢", "Nature", "slow"],
  ["coffee", "☕", "Objects", "cafe"],
  ["tea", "🍵", "Objects"],
  ["pizza", "🍕", "Objects", "food lunch"],
  ["cake", "🍰", "Objects", "birthday"],
  ["birthday", "🎂", "Objects", "cake"],
  ["tada", "🎉", "Objects", "party celebrate hooray"],
  ["confetti_ball", "🎊", "Objects", "celebrate"],
  ["gift", "🎁", "Objects", "present"],
  ["trophy", "🏆", "Objects", "win"],
  ["medal", "🏅", "Objects"],
  ["dart", "🎯", "Objects", "target bullseye"],
  ["bulb", "💡", "Objects", "idea"],
  ["books", "📚", "Objects", "research"],
  ["book", "📖", "Objects"],
  ["memo", "📝", "Objects", "note write"],
  ["pencil2", "✏️", "Objects"],
  ["page_facing_up", "📄", "Objects", "document"],
  ["clipboard", "📋", "Objects"],
  ["file_folder", "📁", "Objects", "folder"],
  ["paperclip", "📎", "Objects", "attach"],
  ["pushpin", "📌", "Objects", "pin"],
  ["calendar", "📆", "Objects", "date"],
  ["date", "📅", "Objects", "calendar"],
  ["hourglass", "⌛", "Objects", "time wait"],
  ["alarm_clock", "⏰", "Objects", "time deadline"],
  ["stopwatch", "⏱️", "Objects", "time"],
  ["email", "📧", "Objects", "mail"],
  ["envelope", "✉️", "Objects", "mail letter"],
  ["telephone_receiver", "📞", "Objects", "phone call"],
  ["computer", "💻", "Objects", "laptop"],
  ["headphones", "🎧", "Objects", "focus music"],
  ["mag", "🔍", "Objects", "search find"],
  ["lock", "🔒", "Objects", "private secure"],
  ["key", "🔑", "Objects"],
  ["scales", "⚖️", "Objects", "law justice balance"],
  ["classical_building", "🏛️", "Objects", "court"],
  ["moneybag", "💰", "Objects", "money"],
  ["chart_with_upwards_trend", "📈", "Objects", "growth"],
  ["rocket", "🚀", "Objects", "launch ship"],
  ["hammer", "🔨", "Objects", "gavel"],
  ["white_check_mark", "✅", "Symbols", "done yes check"],
  ["heavy_check_mark", "✔️", "Symbols", "check done"],
  ["x", "❌", "Symbols", "no wrong"],
  ["warning", "⚠️", "Symbols", "caution"],
  ["no_entry", "⛔", "Symbols", "stop"],
  ["question", "❓", "Symbols"],
  ["exclamation", "❗", "Symbols", "important"],
  ["heart", "❤️", "Symbols", "love"],
  ["blue_heart", "💙", "Symbols", "love"],
  ["green_heart", "💚", "Symbols"],
  ["sparkles", "✨", "Symbols", "new shiny"],
  ["star", "⭐", "Symbols"],
  ["100", "💯", "Symbols", "perfect"],
  ["red_circle", "🔴", "Symbols"],
  ["large_green_circle", "🟢", "Symbols"],
  ["large_yellow_circle", "🟡", "Symbols"],
  ["arrow_right", "➡️", "Symbols"],
  ["arrows_counterclockwise", "🔄", "Symbols", "refresh again"],
  ["speech_balloon", "💬", "Symbols", "comment"],
  ["thought_balloon", "💭", "Symbols"],
  ["bell", "🔔", "Symbols", "notify"],
  ["hourglass_flowing_sand", "⏳", "Symbols", "waiting"],
  ["heavy_plus_sign", "➕", "Symbols", "add"],
];

export const EMOJI: readonly Emoji[] = RAW.map(([code, char, category, also]) => (also ? { code, char, category, also } : { code, char, category }));

const BY_CODE = new Map(EMOJI.map((e) => [e.code, e]));
const BY_CHAR = new Map(EMOJI.map((e) => [e.char, e]));

/** The emoji for a shortcode (with or without colons), or null. */
export function emojiByCode(code: string): Emoji | null {
  return BY_CODE.get(code.replace(/^:|:$/g, "")) ?? null;
}

/** True for an emoji Spector knows (reactions accept only these). */
export function isKnownEmoji(char: string): boolean {
  if (BY_CHAR.has(char)) return true;
  // With a skin tone: the same emoji once the tone is off, and only one that takes a tone.
  if (!TONED.test(char)) return false;
  const plain = char.replace(TONED, "");
  return BASE.test(plain) && (BY_CHAR.has(plain) || BY_CHAR.has(`${plain}\uFE0F`));
}

const TONED = /[\u{1F3FB}-\u{1F3FF}]/u;
const BASE = /^\p{Emoji_Modifier_Base}/u;

/** Skin tones, lightest first; 0 is the plain yellow. */
export const SKIN_TONES = ["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"] as const;

/** An emoji in a skin tone; one that doesn't take a tone stays as it is. */
export function withTone(char: string, tone: number): string {
  const mark = SKIN_TONES[tone];
  const first = String.fromCodePoint(char.codePointAt(0) ?? 0);
  if (!mark || !BASE.test(char) || [...char.replace(/\uFE0F/gu, "")].length !== 1) return char;
  return first + mark;
}

/** Emoji whose code or words start with the query (after the composer's two letters), best first. */
export function searchEmoji(query: string, limit = 8): Emoji[] {
  const q = query.toLowerCase().replace(/^:/, "");
  if (!q) return EMOJI.slice(0, limit);
  const starts: Emoji[] = [];
  const words: Emoji[] = [];
  for (const e of EMOJI) {
    if (e.code.startsWith(q)) starts.push(e);
    else if (e.code.split("_").some((w) => w.startsWith(q)) || e.also?.split(" ").some((w) => w.startsWith(q))) words.push(e);
  }
  return [...starts, ...words].slice(0, limit);
}

/** `+:emoji:` alone reacts to the last message instead of sending. Returns the emoji, or null. */
export function reactionShortcut(text: string): Emoji | null {
  const m = /^\+:([a-z0-9_+-]+):$/.exec(text.trim());
  return m ? emojiByCode(m[1]!) : null;
}

/** The three quick reactions: your recent ones first, then Slack's defaults. */
export function quickReactions(recent: readonly string[]): string[] {
  const out: string[] = [];
  for (const c of [...recent, "✅", "👀", "🙌", "👍"]) {
    if (isKnownEmoji(c) && !out.includes(c)) out.push(c);
    if (out.length === 3) break;
  }
  return out;
}
