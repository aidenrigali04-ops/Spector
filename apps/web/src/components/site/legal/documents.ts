import { LEGAL_FACTS } from "./facts";

/*
 * The Terms and the Privacy policy, as data. Each section has a plain summary for the margin and the words
 * themselves. [[Double brackets]] mark something still to be supplied or confirmed; the page highlights them and the
 * documents can't take effect while one is left.
 *
 * The Privacy policy says what the code does. If you change what Spector collects, keeps, sends out or stores in the
 * browser, change it here in the same pull request.
 */
export type Block = string | { list: string[] } | { rows: [string, string][] };
export interface LegalSection {
  id: string;
  title: string;
  short: string;
  body: Block[];
}
export interface LegalDocument {
  slug: "terms" | "privacy";
  title: string;
  lede: string;
  description: string;
  sections: LegalSection[];
}

const fact = (key: keyof typeof LEGAL_FACTS, blank: string) => LEGAL_FACTS[key] ?? `[[${blank}]]`;
const COMPANY = fact("company", "company’s legal name");
const ADDRESS = fact("address", "mailing address");
const EMAIL = fact("email", "contact email");
const STATE = fact("state", "state");
const REGION = fact("databaseRegion", "where the database is hosted");

export const TERMS: LegalDocument = {
  slug: "terms",
  title: "Terms of service",
  lede: "What you can expect from Spector, and what we expect from you.",
  description: "The terms for using Spector: your account, your work, what the AI does, and what happens if you leave.",
  sections: [
    {
      id: "agreement",
      title: "The agreement",
      short: "Using Spector means agreeing to this page.",
      body: [
        `These terms are an agreement between you and ${COMPANY} (“Spector”, “we”). They cover the Spector website, the workspace, public profiles and the sample firm.`,
        "If you use Spector for a firm or another organization, you agree on its behalf and confirm that you’re allowed to. “You” then means the organization too.",
        "If you and Spector have signed a separate agreement, that agreement wins wherever the two disagree.",
      ],
    },
    {
      id: "account",
      title: "Your account",
      short: "Be 18 or older, be yourself, and keep your sign-in safe.",
      body: [
        "You must be at least 18 to have an account. Give your real name and an email address you control, and keep both up to date.",
        "Each account is for one person. You’re responsible for what happens under yours, so keep your password and your sign-in codes private. Tell us right away if you think someone else has got in.",
        "In a firm’s workspace, the firm’s owners and admins decide who joins, what role each person has and who is removed. The workspace and what’s in it belong to the firm, not to each member.",
      ],
    },
    {
      id: "your-work",
      title: "Your work stays yours",
      short: "We use it to run Spector for you, and for nothing else.",
      body: [
        "You keep every right you have in what you put into Spector: documents, client and matter records, messages, questions and photos. Between you and us, what Spector writes for you is yours as well.",
        "You allow us to store, copy, process and display your work only as needed to run Spector for you, keep it secure, fix it when it breaks and follow the law. That includes sending parts of it to the companies named in our Privacy policy, who work for us.",
        "We don’t use your work to train AI models.",
        "You confirm that you have the right to put your work into Spector, including any consent a client or a court order requires.",
      ],
    },
    {
      id: "ai",
      title: "What the AI writes",
      short: "Read it and check it before you rely on it.",
      body: [
        "Spector uses AI to answer questions, draft documents and check citations. AI can be wrong. It can misread a record, miss a case or state something false with confidence.",
        "A check in Spector compares a citation with the sources it can reach. It isn’t a citator, it doesn’t cover every source, and a passed check doesn’t prove that a case is still good law. The page called “What Spector checks” lists the limits.",
        "You’re responsible for the work you file, send or advise on. Read it, check the sources and use your own professional judgment first, as the rules of your profession require. If a court or a client requires you to disclose the use of AI, that’s yours to do.",
        "Deadlines are the same. Spector counts the days you tell it to count. It doesn’t know your court’s rules or holidays, so confirm every date yourself.",
      ],
    },
    {
      id: "not-a-law-firm",
      title: "We aren’t your lawyer",
      short: "Spector is software. It doesn’t give legal advice.",
      body: [
        "Spector isn’t a law firm. Nothing it shows or writes is legal advice from us, and using it doesn’t make you our client.",
        "If you aren’t a lawyer, don’t act on an answer from Spector without talking to one.",
      ],
    },
    {
      id: "profiles",
      title: "Public profiles",
      short: "Tell the truth on yours. A request isn’t a retainer.",
      body: [
        "If you publish a profile, you confirm that it’s true and current, that you hold the bar admissions it lists and that it follows the advertising rules that apply to you. Students confirm that what they say about their school and experience is true.",
        "While you write, Spector points out wording that states’ advertising rules talk about. It doesn’t cover every rule and it isn’t legal advice, so what your page says is still up to you.",
        "When a profile says an admission was checked, it means a person at Spector found that name and number on the state bar’s own lookup on that day. It isn’t an endorsement, and an admission can change later.",
        "Spector doesn’t recommend lawyers, take a share of fees or charge for a place in the directory. A visitor who asks for a consultation doesn’t become a client by asking. That happens only when they and the lawyer agree to it.",
        "We may take down a profile that’s false, misleading or against these terms.",
      ],
    },
    {
      id: "signing",
      title: "Signing agreements",
      short: "You choose what’s signed here, and make sure it’s valid.",
      body: [
        "Spector lets people sign documents electronically. Each signer agrees to that first, and Spector keeps a record of when and how they signed.",
        "Some documents can’t be signed this way, and some need a witness or a notary. It’s up to you to know when that’s so.",
        "The agreement is between the people who sign it. We aren’t a party to it.",
      ],
    },
    {
      id: "rules",
      title: "What isn’t allowed",
      short: "Don’t break the law, the service or anyone’s trust.",
      body: [
        "Don’t use Spector to:",
        {
          list: [
            "break the law, or help someone else break it",
            "pretend to be someone you aren’t, or claim a license you don’t hold",
            "harass anyone, or send messages people didn’t ask for",
            "get into an account, a workspace or a matter you aren’t allowed to open",
            "test, overload or get around its security, unless we’ve agreed in writing",
            "copy the directory in bulk, or collect people’s contact details from it",
            "build a competing product by copying ours, or resell Spector without our agreement",
          ],
        },
      ],
    },
    {
      id: "price",
      title: "Price",
      short: "No charge without your say-so.",
      body: [
        "The Spector workspace starts with a 7-day free trial, and you don’t need a card to begin. After that it costs $195 a month. Public profiles for lawyers and law students are free. We may set limits, such as the number of questions in a day.",
        "We’ll show you the price and terms before you pay. You’ll be charged only if you choose to subscribe.",
      ],
    },
    {
      id: "changes-to-spector",
      title: "Changes to Spector",
      short: "It’s new, and it will change.",
      body: [
        "We add, change and remove features. If we plan to end something you depend on, we’ll tell you ahead of time when we can, so you can take your work out first.",
        "Spector can be unavailable at times. Keep your own copy of anything you can’t afford to be without, and never let a deadline depend on Spector alone.",
      ],
    },
    {
      id: "leaving",
      title: "Leaving",
      short: "Stop whenever you like, and take your work with you.",
      body: [
        "You can stop using Spector at any time. You can export clients and matters as a spreadsheet, documents as Word or PDF, and calendars as a standard calendar file. To close an account or a workspace, write to us.",
        "We may suspend or close an account that breaks these terms, puts other people at risk or that the law requires us to close. Unless the law or someone’s safety prevents it, we’ll tell you why and give you a chance to take your work out.",
        "The parts of these terms about your work, the AI, responsibility and disputes continue after you leave.",
      ],
    },
    {
      id: "responsibility",
      title: "Limits on responsibility",
      short: "We provide Spector as it is, and our liability has a limit.",
      body: [
        "Spector is provided “as is” and “as available”. As far as the law allows, we make no promises beyond the ones on this page, including any implied warranty of merchantability, fitness for a particular purpose or non-infringement.",
        "As far as the law allows, neither you nor we are liable to the other for lost profits, lost business or indirect or consequential losses, and our total liability for all claims about Spector is limited to [[amount, for counsel to set]].",
        "Nothing here limits liability that the law doesn’t let us limit.",
      ],
    },
    {
      id: "disputes",
      title: "Law and disputes",
      short: "Write to us first.",
      body: [
        "If something goes wrong, write to us first and give us 30 days to put it right.",
        `The law of ${STATE} governs these terms, without its conflict-of-law rules. [[Courts or arbitration, for counsel to decide]].`,
      ],
    },
    {
      id: "contact",
      title: "Changes and contact",
      short: "We’ll tell you before anything important changes.",
      body: [
        "We may update these terms. If a change matters to your rights, we’ll email you at least 30 days before it applies. If you don’t agree, you can close your account before then.",
        `Write to ${COMPANY} at ${EMAIL} or ${ADDRESS}.`,
      ],
    },
  ],
};

export const PRIVACY: LegalDocument = {
  slug: "privacy",
  title: "Privacy policy",
  lede: "What we keep, who else handles it, and how to get it back.",
  description: "What Spector collects, how AI is used on your work, the companies that handle data for us, and your choices.",
  sections: [
    {
      id: "who",
      title: "Who’s responsible",
      short: "For a firm’s files, the firm decides. For your account, we do.",
      body: [
        `Spector is run by ${COMPANY}. This policy covers our website, the workspace, public profiles and the sample firm.`,
        "What a firm puts in its workspace, including information about its clients and the people in its cases, belongs to that firm. We handle it on the firm’s instructions. If you’re a client, a witness or anyone else in a firm’s files, ask the firm about your information. If you write to us, we’ll pass your request on.",
        "For accounts, public profiles, requests sent through our site and the website itself, we’re the ones responsible.",
      ],
    },
    {
      id: "collect",
      title: "What we keep",
      short: "What you give us, and a little about how you connect.",
      body: [
        {
          rows: [
            ["Your account", "Name, email, password (stored so that nobody can read it), role and firm."],
            ["Your work", "Clients, matters, documents, calendars, time, invoices, agreements, questions you ask and the answers."],
            ["Your profile", "If you make one: photo, bio, practice areas, languages, school, experience and contact details. For lawyers, also bar number and state, certifications, how you charge, and your office’s phone and address."],
            ["Requests", "If you ask a lawyer for a consultation: your name, email, phone if you add it, your message and the other people you name."],
            ["Visits to a public profile", "How many times it was opened each day, and whether from the person’s business card, email signature or website badge. Not who opened it."],
            ["Forms and booking", "What you type into a firm’s intake form, and the time you pick. It goes to that firm."],
            ["Signing", "Your name, your signature, what you agreed to, the time, your network (IP) address and your browser. They’re the evidence that you signed."],
            ["Talking to us", "Your name, email, firm and message when you write to us, ask about a plan or ask to hear when sign-up opens."],
            ["Activity", "A record of who did what in a workspace, and server logs with network addresses. We use them for security and to fix problems."],
          ],
        },
        "The sample firm needs no account. What you type there stays in your browser tab and isn’t sent to us.",
        "The free citation checker reads your citation or your brief in your browser and doesn’t send it to us. It asks us for whole volumes of case lists by number, and we count those requests by network address for ten minutes, so nobody can overload it.",
        "So that opening a profile twice in a row counts once, we hold a scrambled form of the visitor’s network address in memory for half an hour. We never store it, and the person whose profile it is can’t see it.",
        "We don’t buy information about you from anyone.",
      ],
    },
    {
      id: "use",
      title: "What we use it for",
      short: "Running Spector. Never ads, and never for sale.",
      body: [
        "We use this information to run Spector, keep it secure, answer you, fix problems, check bar admissions and follow the law. We also send the emails the service needs, such as sign-in codes and invitations.",
        "We don’t sell or rent personal information, we don’t share it for advertising and we don’t show ads.",
      ],
    },
    {
      id: "ai",
      title: "What the AI sees",
      short: "Only what it needs, only for you, and not for training.",
      body: [
        "When you ask a question, check a citation or have something drafted, Spector sends your request and the passages it needs to an AI provider, Anthropic. A document you attach to a chat is stored with that provider while it stays attached.",
        "The AI works with the same permissions as the person asking. If you can’t open a matter, it can’t either when it works for you.",
        "We don’t use your work to train AI models. [[Confirm against the signed Anthropic terms: Anthropic doesn’t train on it either, and how long it keeps it.]]",
        "To look up a case, Spector sends the citation and the case name to public case-law services. It doesn’t send them your document.",
      ],
    },
    {
      id: "companies",
      title: "Who else handles it",
      short: "The companies we need to run Spector, by name.",
      body: [
        {
          rows: [
            ["Vercel", "Runs the website and the app, in Oregon."],
            ["Supabase", `Holds the database and files, and sends sign-in emails. Hosted in ${REGION}.`],
            ["Anthropic", "The AI: questions, drafts and citation checks."],
            ["CourtListener", "Public case law. Gets citations and case names only."],
            ["Caselaw Access Project", "Public case law. Gets the volume and page we look up."],
          ],
        },
        "The first three may use your information only to provide their service to us. If we add or change one, we’ll update this list.",
        "We also share information when you ask us to, when the law requires it, or if the company is sold, in which case this policy continues to protect what we already hold. If the law requires us to hand over a firm’s files, we’ll tell the firm first unless we’re forbidden to.",
      ],
    },
    {
      id: "public",
      title: "What the public can see",
      short: "Only what you or your firm publishes.",
      body: [
        "Colleagues at your firm can see your profile. Nobody outside it can until you publish. A lawyer chooses between the public directory and a private link, and search engines and AI assistants can read a profile in the directory. A law student’s profile is shown only to firms signed in to Spector, or to people with the link.",
        "A firm’s owners and admins can publish a page for the firm. It shows what they write there and the lawyers whose own profiles are in the directory.",
        "You can take either down in Settings at any time. Copies that a search engine has already made can take a while to disappear, and that’s up to the search engine.",
      ],
    },
    {
      id: "cookies",
      title: "Cookies",
      short: "Only the ones that make Spector work.",
      body: [
        "We use no advertising or analytics cookies, so there’s no banner asking you about them. These are the ones we set:",
        {
          rows: [
            ["Signing in", "Keeps you signed in, and remembers for 10 minutes that your password was right while you enter the code."],
            ["Getting started", "Keeps your place while you set up an account, for a day."],
            ["Trying a check", "Recognizes the same browser, for up to 30 days, so you can come back to your result."],
            ["Booking", "Lets you book after sending a firm’s form, for a week."],
            ["Opening a letter", "Remembers for up to 12 hours that you entered the code for a signing link."],
          ],
        },
        "Your browser also remembers settings such as light or dark, the width of a panel and drafts you haven’t sent. Those stay on your device.",
      ],
    },
    {
      id: "keep",
      title: "How long we keep it",
      short: "While you use Spector, then until you ask us to delete it.",
      body: [
        "We keep a workspace and its records for as long as the firm uses Spector.",
        "Citation checks are different. A finished check is removed once it’s more than 30 days old, the next time checks are used, or sooner if you delete it.",
        "A client or matter you delete can be restored for 90 days. Permanent deletion after that isn’t automatic yet, so write to us if you need something gone for good.",
        "Every version of a profile that was published is kept, with the days it was up, even after it’s changed or taken down. Several states ask lawyers to keep copies of their advertising. Only the person whose profile it is and their firm’s owners and admins can open them in Spector.",
        "Signed agreements and the record of who did what are kept as evidence, even if other things are deleted, unless the firm closes its workspace or the law says otherwise.",
      ],
    },
    {
      id: "choices",
      title: "Your choices",
      short: "See it, fix it, take it or have it deleted.",
      body: [
        "You can change your account and profile details in Settings, and export clients, matters, documents and calendars yourself.",
        "You can also ask us for a copy of the information we hold about you, or ask us to correct or delete it. Everyone can ask, wherever they live. We’ll check that it’s really you, reply within 45 days and never treat you worse for asking. If we say no, we’ll tell you why and how to appeal.",
        `Write to ${EMAIL}. Someone you authorize can write for you.`,
      ],
    },
    {
      id: "security",
      title: "How we protect it",
      short: "Carefully. The Security page has the detail.",
      body: [
        "Information is encrypted on its way to us. Signing in to a workspace takes a password and a code sent by email. The database itself limits each person to the firm and the matters they’re allowed to open, and changes to who can see what are recorded.",
        "No system is perfectly safe. If a breach affects your information, we’ll tell you and the firm as the law requires, without unnecessary delay.",
      ],
    },
    {
      id: "contact",
      title: "Changes and contact",
      short: "A person will read it.",
      body: [
        "Spector is for adults. We don’t knowingly keep an account for anyone under 18. A firm’s case files can include information about children, and the firm is responsible for that.",
        "If we change this policy in a way that matters, we’ll email account holders before it applies.",
        `Write to ${COMPANY} at ${EMAIL} or ${ADDRESS}.`,
      ],
    },
  ],
};

export const LEGAL_DOCUMENTS = [TERMS, PRIVACY] as const;

const words = (b: Block): string[] => (typeof b === "string" ? [b] : "list" in b ? b.list : b.rows.flat());

/** Everything in a document that's still to be supplied or confirmed. */
export const blanksIn = (doc: LegalDocument): string[] =>
  doc.sections.flatMap((s) => s.body.flatMap(words)).flatMap((t) => [...t.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]!));
