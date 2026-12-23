import { button, dialog, field, option, picker, toggle } from "../controls";
import type { HelpArticle } from "../types";

export const AGREEMENTS: HelpArticle[] = [
  {
    slug: "get-an-agreement-signed",
    group: "agreements",
    ask: "get an agreement signed",
    short: "On Agreements, pick a letter to start from, choose the client, fill in what’s missing and press Send. Each signer gets their own link.",
    also: "e-sign esign esignature electronic signature docusign send for signature sign engagement letter contract retainer",
    from: "/agreements",
    steps: [
      { say: "Open **Agreements** and press the one you want to start from, such as **Engagement letter**.", at: button("Engagement letter") },
      {
        say: "Start typing the client’s name and pick them from the list.",
        first: [{ at: picker("Client"), type: "Bell" }],
        at: option("Bellhaven Marine Supply Inc.", { begins: true }),
      },
      { say: "Press **Create agreement**. Spector fills in what it already knows.", at: button("Create agreement") },
      {
        say: "Fill in whatever says **Empty**. The letter changes as you type.",
        at: field("Client address Empty"),
        type: "410 Harbor Road, Portland, ME 04101",
      },
      {
        say: "Press **Send**. Nothing goes out yet.",
        first: [
          { at: field("Matter name Empty"), type: "Coastline Freight contract" },
          { at: field("Scope of work Empty"), type: "the dispute with Coastline Freight over late deliveries" },
          { at: field("Hourly rate Empty"), type: "$475" },
          { at: field("Retainer Empty"), type: "$5,000" },
        ],
        at: button("Send"),
      },
      {
        say: "Check who signs. To let your client sign before you do, turn off **Sign it yourself first**.",
        at: toggle("Sign it yourself first"),
      },
      { say: "Press **Send**. The text is locked from here on.", at: button("Send", { inside: dialog("Send for signature") }) },
    ],
    done: { say: "Each signer has their own link. Copy it, or open an email with it already written.", at: button("Copy link") },
    notes: [
      { title: "Who can send", body: "Only lawyers. Anyone else can prepare an agreement and press Ask for approval." },
    ],
    next: ["add-a-client"],
    practise: "/try/agreements",
  },
];
