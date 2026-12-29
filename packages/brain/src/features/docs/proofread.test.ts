import { proofPart, type DocFix, type DocJSON } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { checkProof, docProofreadSystemLayers, DOC_PROOFREAD_PROMPT_VERSION, proofread, type RawProof } from "./proofread";
import { FixtureFeatureModel } from "../fixture";

/** Proofread: which of a model's fixes are kept, and which wait to be looked at. */

const t = (text: string, ...marks: string[]): DocJSON => ({ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: (string | DocJSON)[]): DocJSON => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? t(c) : c)) });
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });
const chip = (label: string): DocJSON => ({ type: "mention", attrs: { kind: "client", id: "c1", label } });

const wordsOf = (content: DocJSON): string => proofPart(content).pieces.map((x) => x.text).join("\n");
/** A dictionary without these words. */
const MISSPELLED = new Set("recieve recieves recieved recieving smyth jon dunmroe beleive dont isnt hte teh tennant insurr lessr exclusve occured honour kyran bellhavn".split(" "));
const misspelled = (word: string) => MISSPELLED.has(word.toLowerCase());
/** The fixes kept of what came back, for a document of these paragraphs. */
const kept = (content: DocJSON, fixes: RawProof["fixes"], names: string[] = []): DocFix[] => {
  const got = checkProof({ fixes }, { part: proofPart(content), words: wordsOf(content), names, misspelled });
  return got.status === "checked" ? got.fixes : expect.fail(got.status);
};
/** One fix in one paragraph: what it became, as "was>now", with why it waits; null when it was left out. */
const one = (text: string, was: string, now: string, { rest = [] as string[], names = [] as string[] } = {}): string | null => {
  const [fix] = kept(doc(p(text), ...rest.map((r) => p(r))), [{ n: 0, was, now }], names);
  return fix ? `${fix.was}>${fix.now}${fix.look ? ` (${fix.look})` : ""}` : null;
};

describe("a slip", () => {
  it("is kept as the words that change, and where they are", () => {
    const [fix] = kept(doc(p("One."), p("The parties will recieve notice of it.")), [{ n: 1, was: "will recieve notice", now: "will receive notice" }]);
    expect(fix).toEqual({ index: 1, start: 17, end: 24, was: "recieve", now: "receive", before: "The parties will ", after: " notice of it." });
  });

  it("is a word misspelled, missing, or typed twice, a wrong form, or its punctuation", () => {
    expect(one("It is seen on reciept.", "It is seen", "It are seen")).toBe("is>are");
    expect(one("It came form the agent.", "came form the", "came from the")).toBe("form>from");
    expect(one("A invoice came.", "A invoice", "An invoice")).toBe("A>An");
    expect(one("It is subject to to the terms.", "to to the", "to the")).toBe("to to>to");
    expect(one("A non-exclusve right.", "non-exclusve right", "non-exclusive right")).toBe("non-exclusve>non-exclusive");
    expect(one("It isnt cured,, he said.", "isnt cured,, he", "isn't cured, he")).toBe("isnt cured,,>isn't cured,");
    expect(one("They meet on monday.", "on monday", "on Monday")).toBe("monday>Monday");
    expect(one("The parties agrees to pay.", "parties agrees to", "parties agree to")).toBe("agrees>agree");
    expect(one("Each of them have signed.", "them have signed", "them has signed")).toBe("have>has");
    expect(one("Tenant pays the the rent.", "the the rent", "the rent")).toBe("the the>the");
    expect(one("Rent is due the first of the month", "of the month", "of the month.")).toBe("month>month.");
    expect(one("It is subject the terms below.", "subject the terms", "subject to the terms")).toBe("subject>subject to");
    expect(one("It ends when hte notice does.", "when hte notice", "when the notice")).toBe("hte>the");
    expect(one("the notice is in writing.", "the notice is", "The notice is")).toBe("the>The");
  });

  it("is written as the document writes: its own apostrophe", () => {
    expect(one("The tenants’ rent isn’t late and the tenants copy is kept.", "the tenants copy", "the tenant's copy")).toBe("tenants>tenant’s (meaning)");
  });
});

describe("a fix that waits to be looked at", () => {
  it("could change what's agreed", () => {
    for (const [text, was, now] of [
      ["Tenant shall give notice.", "Tenant shall give", "Tenant may give"],
      ["Tenant shall assign it.", "shall assign", "shall not assign"],
      ["Tenant dont pay it.", "Tenant dont", "Tenant does"],
      ["The lessor pays the tax.", "The lessor pays", "The lessee pays"],
      ["Pay it within or after June.", "within or after", "within and after"],
      ["The deposit is held.", "The deposit is", "The payment is"],
      ["The buyer signs.", "The buyer", "The payer"],
      ["Rent is paid monthly.", "is paid monthly", "is paid promptly monthly"],
      // The other side of the deal, whatever its ending, and other real words that look alike.
      ["The employer's duties end.", "employer's duties", "employee's duties"],
      ["The lessors insure it.", "The lessors insure", "The lessees insure"],
      ["The insured signs.", "The insured", "The insurer"],
      ["It is renewed each year.", "is renewed", "is reviewed"],
      ["The later of the two.", "The later of", "The latter of"],
      ["It is paid from the trust account.", "paid from the", "paid for the"],
      ["Tenant pays rent.", "Tenant pays", "Tenant paid"],
      ["Payment is do now.", "is do", "is due"],
      // The first word of a sentence is no name for having a capital.
      ["Either you nor the firm may assign it.", "Either you", "Neither you"],
      ["Tenants pay rent.", "Tenants pay", "Tenets pay"],
      // Misspelled, and either side could be meant.
      ["An insurr signs.", "An insurr", "An insured"],
      // Two that were typed twice, and neither left.
      ["It is subject to to the terms.", "subject to to the", "subject the"],
      // A mark that moves what's said.
      ["It covers packing for shipment or distribution.", "shipment or", "shipment, or"],
      ["The board (not the officers) decides.", "board (not the officers) decides", "board not the officers decides"],
      ["Pay rent and/or fees.", "and/or fees", "and or fees"],
      ["Wait... then go.", "Wait... then", "Wait.. then"],
    ] as const)
      expect(one(text, was, now), `${was} > ${now}`).toMatch(/ \(meaning\)$/);
    // Without a dictionary no word is known to be misspelled.
    const content = doc(p("They recieve it."));
    const unknown = checkProof({ fixes: [{ n: 0, was: "They recieve", now: "They receive" }] }, { part: proofPart(content), words: wordsOf(content), names: [] });
    expect(unknown).toMatchObject({ fixes: [{ now: "receive", look: "meaning" }] });
    // The same "not", spelled right.
    expect(one("They dont pay it.", "They dont", "They don't")).toBe("dont>don't");
  });

  it("is on a word with a capital: it may be a name or a term", () => {
    expect(one("The Tennant pays rent.", "The Tennant", "The Tenant", { rest: ["Later the Tenant leaves."] })).toBe("Tennant>Tenant (name)");
    expect(one("Then Kyran signs.", "Then Kyran", "Then Kieran")).toBe("Kyran>Kieran (name)");
    for (const [text, was, now] of [
      ["Recieving the notice starts it.", "Recieving the", "Receiving the"],
      ["It came from Mr. Smyth today.", "Mr. Smyth today", "Mr. Smith today"],
      ["Attn: Smyth", "Attn: Smyth", "Attn: Smith"],
      ["Jon Smyth", "Jon Smyth", "John Smyth"],
      ["See Smith v. Jonse for the rule.", "v. Jonse for", "v. Jones for"],
    ] as const)
      expect(one(text, was, now), was).toMatch(/ \(name\)$/);
    expect(one("Dunmroe will pay.", "Dunmroe will", "Dunmore will", { rest: ["It is paid by Dunmore."] })).toBe("Dunmroe>Dunmore (name)");
  });
});

describe("what no fix touches", () => {
  it("a number, a date, quoted words, a blank, a citation or an address", () => {
    expect(one("Pay $4,200 by June 5.", "Pay $4,200", "Pay $4,300")).toBeNull();
    expect(one("Pay it by June 5.", "by June 5", "by July 5")).toBeNull();
    expect(one("It ends in June, then renews.", "ends in June", "ends in July")).toBeNull();
    expect(one("Pay within ten days.", "within ten days", "within two days")).toBeNull();
    for (const [text, was, now] of [
      ["Deliver it by 5pm today.", "by 5pm", "by 5am"],
      ["Deliver it by 5 p.m. today.", "by 5 p.m.", "by 5 a.m."],
      ["It is $10k at closing.", "is $10k", "is $10m"],
      ["Unit 4B is let.", "Unit 4B", "Unit 4A"],
      ["See Section 4.2(a)(i) here.", "4.2(a)(i) here", "4.2(a)(ii) here"],
      ["See clause (ii) here.", "clause (ii)", "clause (iii)"],
      ["See Article IV here.", "Article IV", "Article VI"],
      ["See Exhibit A here.", "Exhibit A", "Exhibit B"],
      ["Rule 10b-5 bars it.", "Rule 10b-5", "Rule 10a-5"],
      ["Interest is 5% a month.", "is 5% a", "is 5 a"],
      ["The fee is $4,200 a year.", "is $4,200 a", "is €4,200 a"],
      ["A term of 12 to 14 months.", "12 to 14", "14 to 12"],
      ["Due: Jan 2027", "Jan 2027", "Jun 2027"],
      ["It is closed on Tuesdays.", "on Tuesdays", "on Thursdays"],
    ] as const)
      expect(one(text, was, now), was).toBeNull();
    // The period after one isn't a part of it.
    expect(one("It ends in 2027", "in 2027", "in 2027.")).toBe("2027>2027.");
    for (const text of ["“I recieved it on time.", "He wrote ‘I recieved it’ to us.", "I recieved it on time.” He left.", "The 6\" pipe and the \"now I recieved it\" note."]) expect(one(text, "I recieved it", "I received it"), text).toBeNull();
    expect(one("See marlowe.com for it.", "See marlowe.com", "See marlow.com")).toBeNull();
    expect(one("We honour it.", "We honour", "We honor")).toBeNull();
    expect(one("He said “I recieved it” then.", "I recieved it", "I received it")).toBeNull();
    expect(one("Paid by [NEEDED: the recieving bank].", "the recieving bank", "the receiving bank")).toBeNull();
    expect(one("See Smith v. Jones, 410 U.S. 113 (1973).", "410 U.S. 113", "410 US 113")).toBeNull();
    expect(one("Write to billing@marlowe.example today.", "billing@marlowe", "billings@marlowe")).toBeNull();
  });

  it("a defined term, or the capital that makes a word one", () => {
    const rest = ["(the “Services Fee”) is what the Client pays."];
    expect(one("The Services Fee is due.", "The Services Fee", "The Service Fee", { rest })).toBeNull();
    expect(one("The services are due.", "The services", "The Services", { rest })).toBeNull();
    expect(one("It is sold as is; services are billed.", "as is; services", "as is; Services", { rest })).toBeNull();
    expect(one("The Fees are due.", "The Fees are", "The Fines are", { rest })).toBeNull();
    expect(one("Then the Client pays.", "the Client pays", "the client pays", { rest })).toBeNull();
  });

  it("the names on file", () => {
    expect(one("Then Bellhavn Marine signs.", "Then Bellhavn", "Then Bellhaven", { names: ["Bellhavn Marine"] })).toBeNull();
    expect(one("Bellhavn's invoice is due.", "Bellhavn's invoice", "Bellhaven's invoice", { names: ["Bellhavn Marine"] })).toBeNull();
    expect(one("BELLHAVN MARINE", "BELLHAVN MARINE", "BELLHAVEN MARINE", { names: ["Bellhavn Marine"] })).toBeNull();
  });

  it("a chip, a footnote, code, or what's only suggested", () => {
    const content = doc(p("Paid to ", chip("Marlowe LLC"), " by the ", t("tennant", "insertion"), " and it recieves it."));
    expect(kept(content, [{ n: 0, was: "Marlowe LLC", now: "Marlow LLC" }, { n: 0, was: "tennant", now: "tenant" }, { n: 0, was: 'by the <keep n="1"/> and', now: "by and" }])).toEqual([]);
    // What's around them is found where it is in the line.
    const [fix] = kept(content, [{ n: 0, was: "it recieves it", now: "it receives it" }]);
    const line = `Paid to ${"\uFFFC"} by the tennant and it recieves it.`;
    expect(line.slice(fix!.start, fix!.end)).toBe("recieves");
    expect(fix!.before).toContain("by the tennant and it ");
  });

  it("a word that isn't there, or is there twice, and a rewrite", () => {
    expect(one("The rent is due.", "The rents are", "The rent is")).toBeNull();
    // Inside another word it isn't there.
    expect(one("This due date stands.", "is due date", "are due date")).toBeNull();
    expect(one("It is do and it is do.", "is do", "is due")).toBeNull();
    expect(one("The rent is due.", "The rent is due.", "Tenant agrees that every payment falls due at once.")).toBeNull();
    expect(one("The rent is due.", "The rent", "The rent")).toBeNull();
    expect(kept(doc(p("The rent is do.")), [{ n: 7, was: "is do", now: "is due" }])).toEqual([]);
  });
});

describe("the whole", () => {
  it("is in the document's order, and of two on the same words, the first", () => {
    const content = doc(p("They recieve it and beleive it."), p("It is do."));
    const fixes = kept(content, [
      { n: 1, was: "is do", now: "is due" },
      { n: 0, was: "and beleive it", now: "and believe it" },
      { n: 0, was: "They recieve", now: "They receive" },
      { n: 0, was: "recieve it", now: "recieved it" },
    ]);
    expect(fixes.map((f) => f.now)).toEqual(["receive", "believe", "due"]);
  });

  it("asks for nothing when there's nothing to read, and says a refusal", async () => {
    const model = new FixtureFeatureModel({ docs_proofread: () => ({ fixes: [{ n: 0, was: "is do", now: "is due" }] }) });
    const ask = (content: DocJSON) => proofread({ title: "Note", part: proofPart(content), words: wordsOf(content), names: [] }, model);
    expect(await ask(doc(p()))).toEqual({ status: "empty" });
    expect(await ask(doc(p("It is do.")))).toMatchObject({ status: "checked", fixes: [{ now: "due" }], next: null, skipped: [] });
  });

  it("names no provider, and says its version", () => {
    const text = JSON.stringify(docProofreadSystemLayers());
    expect(text).toContain(DOC_PROOFREAD_PROMPT_VERSION);
    expect(text).not.toMatch(/anthropic|claude|openai|gemini/i);
  });
});
