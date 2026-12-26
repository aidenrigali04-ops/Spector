import { button, dialog, field, item, link, option, picker, region, toggle, words } from "../controls";
import type { HelpArticle } from "../types";

/** The one the sample firm has out for signature. The article that takes it back comes after the ones that need it out. */
const SENT = "Hourly fee agreement";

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
    next: ["see-who-has-signed", "have-someone-sign-in-person", "make-our-own-agreement-template"],
    practise: "/try/agreements",
  },
  {
    slug: "see-who-has-signed",
    group: "agreements",
    ask: "see who has signed",
    short: "Open the agreement. The line at the top shows who has opened it, who has signed and whose turn it is.",
    also: "status signed viewed opened waiting pending track progress audit trail history certificate reminder remind chase nudge",
    from: "/agreements",
    steps: [
      { say: "On **Agreements**, open it. The card already says where it is, such as **Viewed**.", at: link(SENT) },
      { say: "The line at the top shows whose turn it is, and when they opened it.", at: button("Now: Jordan signs", { begins: true }), look: true },
      { say: "To give them a nudge, press the three dots, then **Remind**.", first: [{ at: button("More actions") }], at: item("Remind Jordan Pike") },
    ],
    done: { say: "Copy their link into your own email, or press **Email** to open one with it already written.", at: button("Copy link", { inside: dialog("Pass the links on") }) },
    notes: [
      { title: "Every step, with its time", body: "The History tab lists when it was sent, opened and signed, and by whom. Copy and audit trail, under the three dots, is the same record to keep or print." },
      { title: "When everyone has signed", body: "The signed copy files itself with the client and the matter." },
    ],
    next: ["change-an-agreement-i-sent", "have-someone-sign-in-person"],
    practise: "/try/agreements",
  },
  {
    slug: "have-someone-sign-in-person",
    group: "agreements",
    ask: "have someone sign in person",
    short: "Send the agreement, then press Sign in person beside their name and hand them your screen.",
    also: "in office meeting desk tablet ipad same device wet signature face to face walk in",
    from: "/agreements",
    steps: [
      { say: "Open the agreement you sent.", at: link(SENT) },
      { say: "Press **Sign in person** beside their name.", at: button("Sign in person") },
      { say: "Press **Open for** and their name, then hand them the screen.", at: button("Open for Jordan Pike") },
    ],
    done: { say: "They read it, tick the box and press **Start signing**. It takes them to each place they need to sign.", at: button("Start signing") },
    notes: [{ title: "It’s on the record", body: "The history says it was signed in person, and that you were there." }],
    next: ["see-who-has-signed", "get-an-agreement-signed"],
  },
  {
    slug: "change-an-agreement-i-sent",
    group: "agreements",
    ask: "change an agreement I’ve already sent",
    short: "Open it, press the three dots and choose Revert to draft. The links you sent stop working. Change it and send it again.",
    also: "recall withdraw void cancel unsend edit after sending mistake wrong revert draft correct fix resend",
    from: "/agreements",
    steps: [
      { say: "Open the agreement.", at: link(SENT) },
      { say: "Press the three dots, then **Revert to draft**.", first: [{ at: button("More actions") }], at: item("Revert to draft") },
      { say: "Press **Revert to draft**. The links you sent stop working.", at: button("Revert to draft", { inside: dialog("Revert to a draft?") }) },
    ],
    done: { say: "Change what you need to, then press **Send** again. Each signer gets a new link.", at: button("Send") },
    notes: [
      { title: "To cancel it for good", body: "Choose Void instead and say why. The reason stays on your firm’s record, and signers don’t see it." },
      { title: "If only the signer is wrong", body: "Press Change beside their name. The agreement can stay out." },
    ],
    next: ["see-who-has-signed", "get-an-agreement-signed"],
  },
  {
    slug: "make-our-own-agreement-template",
    group: "agreements",
    ask: "make our own agreement template",
    short: "Open All templates, duplicate the starter closest to yours and change the words. It’s there for everyone at your firm.",
    also: "firm template engagement letter retainer fee agreement standard form custom duplicate variables merge fields own wording",
    from: "/agreements",
    steps: [
      { say: "On **Agreements**, open **All templates**.", at: link("All templates") },
      {
        say: "Press the three dots on the starter closest to yours, then **Duplicate to edit**.",
        first: [{ at: button("More for Hourly fee agreement", { inside: region("Spector's starters") }) }],
        at: item("Duplicate to edit"),
      },
      { say: "Give it a name your colleagues will know.", at: field("Template name"), type: "Hourly fee agreement: litigation" },
      {
        say: "Change the words to yours. The shaded ones, such as **Client name**, fill themselves in each time.",
        first: [{ at: words("The Firm sends an invoice each month.", { begins: true }), select: true }, { at: field("Agreement text"), write: "The Firm sends an invoice on the first of each month. Each is due within 15 days." }],
        at: words("The Firm sends an invoice on the first", { begins: true }),
        look: true,
      },
    ],
    done: { say: "It’s under **Templates** for everyone at the firm. Press **Use template** on it to start an agreement.", at: button("Use template") },
    notes: [
      { title: "Who signs, and where", body: "The Parties tab says who signs. The Fields tab puts signatures, initials and dates on the page: click one, or drag it to its place." },
      { title: "From an agreement you already like", body: "Open it, press the three dots, then Save as template." },
    ],
    next: ["keep-a-clause-to-use-again", "get-an-agreement-signed", "make-a-document-template"],
  },
  {
    slug: "keep-a-clause-to-use-again",
    group: "agreements",
    ask: "keep a clause to use again",
    short: "Open Clause library and press New clause. It’s one press away in every agreement after that.",
    also: "clause library bank boilerplate snippet standard language reuse paragraph saved text insert",
    from: "/agreements",
    steps: [
      { say: "On **Agreements**, open **Clause library**.", at: link("Clause library") },
      { say: "Press **New clause**.", at: button("New clause") },
      { say: "Give it a **Title** you’ll find it by.", at: field("Title"), type: "Paying late" },
      {
        say: "Write the clause and press **Add clause**.",
        first: [{ at: field("Agreement text"), type: "If an invoice is more than 30 days late, we may stop work until it is paid. We will tell you in writing first." }],
        at: button("Add clause"),
      },
    ],
    done: { say: "It’s in the library for the whole firm. To use it, press the **Clause** button above the text of any draft.", at: button("Paying late", { begins: true }) },
    notes: [
      { title: "Straight from a draft", body: "Select the words in an agreement and press Save as clause above the text." },
      { title: "In a document too", body: "It’s one library for both. In Docs, press Insert, then Clause, to use one. Select some words and press Insert, then Save as clause, to keep them." },
    ],
    next: ["make-our-own-agreement-template", "get-an-agreement-signed"],
  },
];
