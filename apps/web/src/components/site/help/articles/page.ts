import { button, choice, field, heading, link, option, picker, toggle, words } from "../controls";
import type { HelpArticle } from "../types";

export const PAGE: HelpArticle[] = [
  {
    slug: "publish-my-profile",
    group: "page",
    ask: "put my profile in the lawyer directory",
    short: "In Settings, open Your profile, say you’re a practicing lawyer, fill it in and publish it. It joins the directory once we’ve checked your bar number.",
    also: "public profile directory listing claim page bio photo headline bar number license admission verified clients find me marketing website free",
    from: "/settings",
    steps: [
      { say: "In Settings, open **Your profile**.", at: link("Your profile") },
      { say: "Turn on the switch that says you’re a **practicing lawyer**.", at: toggle("I'm a practicing lawyer") },
      {
        say: "Fill in what a client looks for. The **Preview** shows your page as you write.",
        first: [{ at: field("Headline Optional"), type: "Trial lawyer for business disputes" }],
        at: field("About Optional"),
        type: "I help companies settle contract disputes, and try the ones that don’t settle.",
      },
      { say: "Choose **Public**, then press **Save profile**.", first: [{ at: button("Litigation") }, { at: choice("Public", { begins: true }) }], at: button("Save profile") },
      {
        say: "Under **Bar admissions**, add your state and bar number, and press **Add admission**.",
        first: [{ at: picker("State admitted") }, { at: option("New Jersey") }, { at: field("Bar number"), type: "0000512" }, { at: field("Year admitted Optional"), type: "2012" }],
        at: button("Add admission"),
      },
      { say: "Press **Publish profile**.", at: button("Publish profile") },
    ],
    done: { say: "Your page is live, at an address of its own. It joins the directory when we’ve matched your bar number with the state bar’s records.", at: words("Live · Public") },
    notes: [
      { title: "Your bar number", body: "We use it only to check that you’re admitted. It never shows on your page." },
      { title: "Your photo", body: "Press Upload photo at the top of the same page. It’s cropped to a square." },
      { title: "If your firm approves profiles", body: "Yours goes to an owner or admin first, and it’s live when they say yes. If they turn it down, you see why." },
    ],
    next: ["answer-someone-who-wrote", "make-a-firm-page"],
    practise: "/try",
  },
  {
    slug: "make-a-firm-page",
    group: "page",
    ask: "make a page for our firm",
    short: "In Settings, open Firm, then Public page. Write a few lines, say how to reach you, and publish. Your lawyers with a profile in the directory are on it.",
    also: "firm profile public page website directory law firm listing address phone publish",
    as: "Elena",
    from: "/settings/firm",
    steps: [
      { say: "In Settings, open **Firm**, then press **Public page**.", at: link("Public page") },
      {
        say: "Fill in **What people read first**: one line on what the firm does, and a little about it.",
        first: [{ at: field("In one line, what the firm does Optional"), type: "Family law for Brooklyn and Queens" }],
        at: field("About the firm Optional"),
        type: "Custody, support and divorce, in English and Korean. We settle what can be settled and go to court for the rest.",
      },
      {
        say: "Fill in **How to reach you**, then press **Save**.",
        first: [{ at: field("Phone Optional"), type: "(555) 010-0142" }, { at: field("Website Optional"), type: "park-family.example" }, { at: field("City Optional"), type: "Brooklyn" }],
        at: button("Save"),
      },
      { say: "Press **Publish**.", at: button("Publish") },
    ],
    done: { say: "It’s live, at an address you can put on a card or in an email.", at: heading("Your page is public") },
    notes: [
      { title: "It needs one lawyer in the directory", body: "That way nobody can put up a firm that isn’t real. Each lawyer publishes their own profile." },
      { title: "Who can change it", body: "Owners and admins. Take down removes the page, and what you wrote is kept." },
    ],
    next: ["publish-my-profile", "add-our-logo"],
  },
  {
    slug: "answer-someone-who-wrote",
    group: "page",
    ask: "answer someone who wrote through my page",
    short: "In Settings, open Your profile, then Requests. Add them to Clients, which runs your conflict check, then reply by email.",
    also: "consultation request new client lead inquiry message contact reply respond potential client intake",
    as: "Elena",
    from: "/settings/profile",
    steps: [
      { say: "In Settings, open **Your profile**, then press **Requests**.", at: link("Requests", { begins: true }) },
      { say: "Read what they wrote, then press **Add to Clients**. You’ll know about a conflict before you reply.", at: button("Add to Clients") },
    ],
    done: { say: "They’re a lead in Clients, with everything they told you.", at: heading("Consultation request from your Spector page") },
    notes: [
      { title: "How you hear about it", body: "The bell in the sidebar says who wrote. Each request waits in Requests until you’ve dealt with it." },
      { title: "Replying", body: "Reply by email opens a message in your own email program, so the answer comes from you." },
      { title: "They aren’t a client yet", body: "The form says so, and asks them to leave out anything confidential." },
    ],
    next: ["check-for-conflicts", "write-down-a-call", "open-a-matter"],
  },
  {
    slug: "invite-a-student-to-interview",
    group: "page",
    ask: "invite a law student to interview",
    short: "In Settings, open Your profile, then Requests, and press Find an intern. Open a student’s page and offer up to three times.",
    also: "intern internship hire hiring law student summer associate clerk recruit candidate resume job",
    from: "/settings/profile/requests",
    steps: [
      { say: "In Settings, open **Your profile**, then **Requests**, and press **Find an intern**.", at: link("Find an intern") },
      { say: "Look by interest, place and the season they’re free, and open the page of someone you like.", at: link("Amara Bello") },
      {
        say: "Write a few lines, offer up to three times, and press **Send invitation**.",
        first: [
          { at: field("Message"), type: "We handle employment cases for small companies. Could we talk about a spring internship?" },
          { at: field("Time 1"), type: "next Tuesday at 10:00" },
          { at: field("Time 2, optional"), type: "next Thursday at 14:00" },
        ],
        at: button("Send invitation"),
      },
    ],
    done: { say: "They pick a time, or write back.", at: words("Amara has your invitation", { begins: true }) },
    notes: [
      { title: "Where the answer shows up", body: "Under Interviews you asked for, in Requests." },
      { title: "What’s on their page", body: "School and year are as the student entered them. Ask for a transcript if you need one." },
    ],
    next: ["give-someone-a-task", "invite-my-team"],
  },
];
