/**
 * How a lawyer adds their Spector link in each assistant, and the words the setup page gives them to copy.
 * The steps name each assistant's own menus as they are on `verifiedOn`; when an assistant moves a menu, the fix
 * is here and nowhere else. Spector's own words say "connector" and "your link"; an assistant's menu label is
 * quoted as it appears there, whatever it says.
 */
export interface AssistantSetup {
  id: "chatgpt" | "claude" | "cursor";
  name: string;
  /** A link that adds the connector in one click, where the assistant has one. */
  oneClick?: (linkUrl: string) => string;
  oneClickLabel?: string;
  steps: string[];
  /** Who can add a connector there, when not everyone can. */
  needs?: string;
  ifNothingHappens: string[];
  /** YYYY-MM-DD: the day these steps were checked against the assistant's own help pages. */
  verifiedOn: string;
}

const base64 = (value: string) => (typeof btoa === "function" ? btoa(value) : Buffer.from(value, "utf8").toString("base64"));

export const ASSISTANTS: readonly AssistantSetup[] = [
  {
    id: "claude",
    name: "Claude",
    steps: [
      "Open Claude’s connectors page: “Customize”, then “Connectors”.",
      "Click “+ Add”, then “Add custom connector”.",
      "Paste your link and click “Continue”.",
      "Under “Sign-in method” choose “No sign-in”, then click “Add”.",
    ],
    ifNothingHappens: [
      "Start a new chat: a connector joins chats opened after it was added.",
      "On the free plan Claude allows one custom connector. Remove another one first.",
      "Say “Check this with Spector” in your message so Claude reaches for it.",
    ],
    verifiedOn: "2026-12-27",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    steps: [
      "On chatgpt.com, open “Plugins”.",
      "Click the plus button, then “Add custom MCP server”.",
      "Type the name Spector and paste your link under “Connection”.",
      "Tick “I understand and want to continue”, then “Create as a plugin”.",
    ],
    needs: "ChatGPT allows this on Business, Enterprise and Edu plans, on the web. On Business an admin or owner adds it.",
    ifNothingHappens: [
      "Use ChatGPT on the web: its phone app can’t add a connector.",
      "If there is no “Add custom MCP server” choice, your plan or your admin doesn’t allow it yet.",
      "Say “Check this with Spector” in your message so ChatGPT reaches for it.",
    ],
    verifiedOn: "2026-12-27",
  },
  {
    id: "cursor",
    name: "Cursor",
    oneClick: (linkUrl) => `cursor://anysphere.cursor-deeplink/mcp/install?name=Spector&config=${encodeURIComponent(base64(JSON.stringify({ url: linkUrl })))}`,
    oneClickLabel: "Add to Cursor",
    steps: [
      "Click “Add to Cursor” above. Cursor opens and shows Spector.",
      "Click “Install” in Cursor.",
      "No button? Open Cursor’s settings, find its “MCP” page and add your link there.",
    ],
    ifNothingHappens: [
      "Cursor has to be installed on this computer for the button to open it.",
      "In Cursor’s settings, check that Spector is switched on.",
      "Say “Check this with Spector” in your message so Cursor reaches for it.",
    ],
    verifiedOn: "2026-12-27",
  },
];

/** A first thing to try: one real citation and one that a chatbot made up in a real case (Mata v. Avianca, 2023). */
export const TRY_PROMPT = [
  "Check this with Spector:",
  "",
  "Separate schools are inherently unequal. Brown v. Board of Education, 347 U.S. 483 (1954). An airline’s bankruptcy stay tolls the limitations period for a passenger’s injury claim. Varghese v. China Southern Airlines Co., 925 F.3d 1339 (11th Cir. 2019).",
].join("\n");

export const AUTOMATIC_INSTRUCTION = "Before you show me any legal draft that cites cases, statutes or the record, check it with Spector and apply its findings.";
