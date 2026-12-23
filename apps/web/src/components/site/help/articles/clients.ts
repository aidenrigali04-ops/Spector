import { button, dialog, field, heading } from "../controls";
import type { HelpArticle } from "../types";

export const CLIENTS: HelpArticle[] = [
  {
    slug: "add-a-client",
    group: "clients",
    ask: "add a client",
    short: "On Clients, press Create client, type their name and press Create client again. Spector checks the name for conflicts while you type.",
    also: "new customer contact lead create person company organization intake conflict check conflicts of interest",
    from: "/clients",
    steps: [
      { say: "Open **Clients** and press **Create client**.", at: button("Create client") },
      {
        say: "Type the client’s **Name**. Spector looks for it among your clients, former clients and everyone on the other side, and tells you what it finds.",
        at: field("Name"),
        type: "Harbor Light Bakery",
      },
      {
        say: "Add an email or a phone number if you have one, then press **Create client**.",
        first: [{ at: field("Email Optional"), type: "hello@harborlight.example" }],
        at: button("Create client", { inside: dialog("Create client") }),
      },
    ],
    done: { say: "The client has a page of their own. Their matters, documents, agreements and calls gather here.", at: heading("Harbor Light Bakery") },
    notes: [
      { title: "A person or a company", body: "Pick Person at the top of the form for someone hiring you themselves, and Organization for a company." },
      { title: "If the conflict check finds someone", body: "You see who matched and why before you create anything. You can still go ahead: the decision is yours, and the search is kept." },
    ],
    next: ["get-an-agreement-signed"],
    practise: "/try/clients",
  },
];
