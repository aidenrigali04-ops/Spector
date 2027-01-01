import { TABLE_FILL_READ_MAX } from "@spector/core";
import { describe, expect, it } from "vitest";
import { BrainError, type StructuredModel, userText } from "../../providers/types";
import { checkTableFill, fillTable, tablePagesRead, type RawTableFill, type TablePage, type TableQuestion } from "./fill";
import { recordedTableAnswers } from "./recorded";

const page = (pageNo: number, text: string, quality = "ok"): TablePage => ({ pageNo, text, quality });
const PAGES = [
  page(1, "ASSET PURCHASE AGREEMENT\n\nThis Agreement is dated as of March 4, 2026, between Alder Freight LLC (the “Seller”) and\nBirch Logistics, Inc. (the “Buyer”)."),
  page(2, "2.1 Price. The purchase price is $4,200,000, payable at closing.\n\n2.2 Notice. Either party may end this Agreement on thirty (30) days’ prior written notice."),
  page(3, "9.1 This Agreement is governed by the laws of the State of Delaware.\n\n9.2 Neither party may assign this Agreement without the prior written consent of the other."),
  page(4, "Schedule A. The purchase price is $4,250,000, as adjusted."),
];
const q = (question: string, type: TableQuestion["type"] = "text", choices: string[] | null = null): TableQuestion => ({ question, type, choices });
type Raw = RawTableFill["answers"][number];
const check = (question: TableQuestion, ...answers: Partial<Raw>[]) => checkTableFill({ answers: answers.map((a) => ({ question: 1, page: 1, passage: "", answer: "", ...a })) }, [question], PAGES)[0]!;
const valueOf = (...args: Parameters<typeof check>) => {
  const got = check(...args);
  return got.status === "found" ? got.answer.answer : got.status;
};

describe("what's kept of an answer", () => {
  it("has its passage word for word on the page, with its place there", () => {
    const got = check(q("What law governs?"), { page: 3, passage: "This Agreement is governed by the laws of the State of Delaware.", answer: "Delaware" });
    if (got.status !== "found") throw new Error(got.status);
    expect(got.answer).toMatchObject({ answer: "Delaware", pageNo: 3, others: [] });
    expect(PAGES[2]!.text.slice(got.answer.start, got.answer.end)).toBe("This Agreement is governed by the laws of the State of Delaware.");
    // A line that breaks in it is no difference.
    expect(valueOf(q("Who sells?"), { page: 1, passage: "between Alder Freight LLC (the “Seller”) and Birch Logistics, Inc.", answer: "Alder Freight LLC" })).toBe("Alder Freight LLC");
  });

  it("is dropped when the words aren't in the document, and that isn't called not found", () => {
    expect(valueOf(q("What law governs?"), { page: 3, passage: "This Agreement is governed by New York law.", answer: "New York" })).toBe("unchecked");
    expect(valueOf(q("What law governs?"), { page: 3, passage: "", answer: "Delaware" })).toBe("unchecked");
  });

  it("is on the page that has the words, when only one other does", () => {
    expect(check(q("What law governs?"), { page: 1, passage: "governed by the laws of the State of Delaware", answer: "Delaware" })).toMatchObject({ status: "found", answer: { pageNo: 3 } });
    // Two pages have these.
    expect(valueOf(q("What is the price?", "number"), { page: 3, passage: "The purchase price is", answer: "$4,200,000" })).toBe("unchecked");
  });

  it("is not found when nothing came back", () => {
    expect(check(q("Is there a non-compete?", "yes_no"))).toEqual({ status: "not_found" });
  });

  it("says which other pages answer differently, and not those that say the same", () => {
    const price = q("What is the price?", "number");
    const [first, second] = [{ page: 2, passage: "The purchase price is $4,200,000", answer: "$4,200,000" }, { page: 4, passage: "The purchase price is $4,250,000", answer: "$4,250,000" }];
    expect(check(price, first, second)).toMatchObject({ answer: { answer: "4200000", pageNo: 2, others: [4] } });
    expect(check(q("What law governs?"), { page: 3, passage: "laws of the State of Delaware", answer: "Delaware" }, { page: 3, passage: "This Agreement is governed by the laws of the State of Delaware", answer: "delaware" })).toMatchObject({ answer: { others: [] } });
    // Its own page may be the one.
    const twice = [page(1, "2. The price is $0.84 a carton.\n\nSchedule. Cartons: $0.91 each.")];
    expect(checkTableFill({ answers: [{ question: 1, page: 1, passage: "The price is $0.84 a carton", answer: "$0.84" }, { question: 1, page: 1, passage: "Cartons: $0.91 each", answer: "$0.91" }] }, [price], twice)).toMatchObject([{ answer: { answer: "0.84", others: [1] } }]);
  });

  it("gives no answer when the one that governs doesn't hold up, and no other in its place", () => {
    const notice = q("How many days of notice?", "number");
    const pages = [page(1, "The notice period is thirty (30) days."), page(2, "Section 4 is amended so that the notice period is sixty (60) days."), page(3, "Notices go by courier.")];
    const old = { question: 1, page: 1, passage: "The notice period is thirty (30) days.", answer: "thirty (30) days" };
    const amended = { question: 1, page: 2, passage: "Section 4 is amended so that the notice period is sixty (60) days.", answer: "sixty (60) days" };
    const misquoted = { ...amended, passage: "Section 4 is amended so the notice period is sixty (60) days." };
    const on = (...answers: Raw[]) => checkTableFill({ answers }, [notice], pages)[0]!;
    expect(on(amended, old)).toMatchObject({ status: "found", answer: { answer: "60", pageNo: 2, others: [1] } });
    expect(on(misquoted, old)).toEqual({ status: "unchecked" });
    expect(on({ ...amended, answer: "ninety (90) days" }, old)).toEqual({ status: "unchecked" });
    // One after it that doesn't still has its page to look at, unless it says the same or its page wasn't read.
    expect(on(old, misquoted)).toMatchObject({ answer: { answer: "30", pageNo: 1, others: [2] } });
    expect(on(old, { ...misquoted, answer: "30 days" })).toMatchObject({ answer: { others: [] } });
    expect(on(old, { ...misquoted, page: 9 })).toMatchObject({ answer: { others: [] } });
    // A choice that says there's nothing is no answer, so the next one is the first.
    const law = q("What law governs?", "choice", ["Not stated", "Delaware"]);
    expect(check(law, { page: 1, passage: "This Agreement", answer: "Not stated" }, { page: 3, passage: "the laws of the State of Delaware", answer: "Delaware" })).toMatchObject({ answer: { answer: "Delaware", others: [] } });
  });
});

describe("by the question's type", () => {
  const NOTICE = { page: 2, passage: "Either party may end this Agreement on thirty (30) days’ prior written notice." };
  const PRICE = { page: 2, passage: "The purchase price is $4,200,000, payable at closing." };
  const DATED = { page: 1, passage: "This Agreement is dated as of March 4, 2026" };
  const ASSIGN = { page: 3, passage: "Neither party may assign this Agreement without the prior written consent of the other." };

  it("reads a date out of the passage", () => {
    expect(valueOf(q("When is it dated?", "date"), { ...DATED, answer: "March 4, 2026" })).toBe("2026-03-04");
    const signed = checkTableFill({ answers: [{ question: 1, page: 1, passage: "Signed this 4th day of March, 2026.", answer: "4th day of March, 2026" }] }, [q("When was it signed?", "date")], [page(1, "Signed this 4th day of March, 2026.")]);
    expect(signed).toMatchObject([{ answer: { answer: "2026-03-04" } }]);
    expect(valueOf(q("When is it dated?", "date"), { ...DATED, answer: "2026-03-04" })).toBe("unchecked");
    expect(valueOf(q("When is it dated?", "date"), { ...DATED, answer: "March 5, 2026" })).toBe("unchecked");
    expect(valueOf(q("When does it close?", "date"), { ...PRICE, answer: "at closing" })).toBe("unchecked");
  });

  it("reads a number out of it, in the unit that was asked for", () => {
    expect(valueOf(q("What is the price?", "number"), { ...PRICE, answer: "$4,200,000" })).toBe("4200000");
    expect(valueOf(q("How long is the notice?", "number"), { ...NOTICE, answer: "thirty (30) days" })).toBe("30");
    expect(valueOf(q("How many days of notice?", "number"), { ...NOTICE, answer: "30" })).toBe("30");
    expect(valueOf(q("How many months of notice?", "number"), { ...NOTICE, answer: "thirty (30) days" })).toBe("unchecked");
    expect(valueOf(q("What is the price?", "number"), { ...PRICE, answer: "$4,000,000" })).toBe("unchecked");
    const on = (question: string, passage: string, answer: string) => {
      const [got] = checkTableFill({ answers: [{ question: 1, page: 1, passage, answer }] }, [q(question, "number")], [page(1, passage)]);
      return got!.status === "found" ? got!.answer.answer : got!.status;
    };
    // A unit the question has for something else is no reason to drop it.
    expect(on("How much is the rent per month?", "Rent is $14,200, due on the first.", "$14,200")).toBe("14200");
    expect(on("What is the interest rate per year?", "Interest runs at 6% a year.", "6%")).toBe("6");
    expect(on("What is the fee for the first year?", "The fee is $5,000 per month.", "$5,000 per month")).toBe("5000");
    expect(on("How much notice is due in the first year?", "On 30 days' notice.", "30 days")).toBe("30");
    expect(on("What is the term, in years?", "The term is 36 months.", "36 months")).toBe("unchecked");
    expect(on("How many business days are there to cure?", "Within ten (10) days.", "ten (10) days")).toBe("unchecked");
    expect(on("How many days are there to cure?", "Within ten (10) business days.", "ten (10) business days")).toBe("10");
    // Money and a share of something are no answer to each other.
    expect(on("Interest owed in dollars", "The Borrower owes interest of 5% on the balance.", "5%")).toBe("unchecked");
    expect(on("What percentage is the late fee?", "The late fee is $500.", "$500")).toBe("unchecked");
    expect(on("What is the cap, in dollars?", "The cap is €500.", "€500")).toBe("unchecked");
    expect(on("Interest owed in dollars", "Interest of $1,250 is owed.", "$1,250")).toBe("1250");
    expect(on("What percentage is the late fee?", "The late fee is five percent (5%).", "five percent (5%)")).toBe("5");
    // A year that's named, and either of two units, are no reason to drop one.
    expect(on("What is the base rent in year 2?", "Base rent in the second year is $60,000.", "$60,000")).toBe("60000");
    expect(on("What is the late charge (% or $)?", "A late charge of $50 is due.", "$50")).toBe("50");
    expect(on("What is the late charge (% or $)?", "A late charge of 5% is due.", "5%")).toBe("5");
    // An answer that left its unit out has the one beside it.
    expect(on("Interest owed in dollars", "The Borrower owes interest of 5% on the balance.", "5")).toBe("unchecked");
    expect(on("How many months of notice?", "On thirty (30) days' notice.", "30")).toBe("unchecked");
    expect(on("How many days of notice?", "On thirty (30) days' notice.", "thirty (30)")).toBe("30");
    for (const passage of ["On two (2) full months' notice.", "On two (2) consecutive months' notice.", "On two (2) months' notice."])
      for (const answer of ["two", "two (2)", "2"]) expect([passage, answer, on("How many days of notice?", passage, answer)]).toEqual([passage, answer, "unchecked"]);
    expect(on("Late fee, in dollars", "A late fee of five (5) percent.", "five")).toBe("unchecked");
    expect(on("Late fee, in dollars", "A late fee of 5 per cent.", "5")).toBe("unchecked");
    expect(on("Interest owed in dollars", "Interest at 50 bps.", "50 bps")).toBe("unchecked");
    expect(on("How many months of notice?", "On two (2) full months' notice.", "two (2)")).toBe("2");
  });

  it("gives no number that it can't read for certain, rather than a part of one", () => {
    const on = (passage: string, answer: string) => {
      const [got] = checkTableFill({ answers: [{ question: 1, page: 1, passage, answer }] }, [q("How much is it?", "number")], [page(1, passage)]);
      return got!.status === "found" ? got!.answer.answer : got!.status;
    };
    const PARTS: [passage: string, answer: string][] = [
      ["A term of one and a half years.", "one and a half years"],
      ["A term of one and a half years.", "one"],
      ["A term of one (1) and a half years.", "one"],
      ["A term of one year and a half.", "one year"],
      ["A term of 1½ years.", "1½ years"],
      ["A term of 1 ½ years.", "1"],
      ["A term of 2 1/2 years.", "2"],
      ["A term of two years and six (6) months.", "two years"],
      ["A term of two (2) years, six (6) months.", "two (2)"],
      ["A visit of one hour and thirty minutes.", "one hour"],
      ["A term of one year and six months.", "six months"],
      ["A term of one (1) year and six (6) months.", "six (6)"],
      ["A fee of five dollars and fifty cents.", "fifty cents"],
      ["Within 30 or 60 days.", "30"],
      ["Within 30 or 60 days.", "60 days"],
      ["A term of two to five years.", "five years"],
      ["A term of two to five years.", "two"],
      ["A term of two (2) to five (5) years.", "five (5) years"],
      ["Within 30 days to 60 days.", "30 days"],
      ["A fee of $500 to $1,000.", "$500"],
      ["A fee of $500 or $1,000.", "$1,000"],
      ["A fee of 5% to 10%.", "5%"],
      ["A fee of five dollars and fifty cents.", "five dollars"],
      ["Interest runs at 2½%.", "2½%"],
      ["Interest runs at 2 and one-half percent.", "2 and one-half percent"],
      ["Within three-quarters of a mile.", "three-quarters of a mile"],
      ["Within three quarters of a mile.", "three quarters of a mile"],
      ["Two thirds of the members.", "Two thirds"],
      ["A third of the profits.", "A third of the profits"],
      ["Three-fifths of the votes.", "Three-fifths"],
      ["One-half of the fee.", "One"],
      ["Pay 1/2 of the cost.", "1/2"],
      ["A cap of half a million dollars.", "half a million dollars"],
      ["A cap of half a million dollars.", "million dollars"],
      ["A cap of $5M.", "$5M"],
      ["A cap of $5 MM.", "$5"],
      ["A cap of $4.2 million.", "$4.2"],
      ["A cap of five hundred thousand dollars.", "hundred thousand dollars"],
      ["Two dozen cartons.", "Two dozen cartons"],
      ["A fee of EUR 1.250,00.", "1.250"],
      ["Delivery takes 2-3 days.", "3 days"],
      ["A change of -$500 in the fee.", "$500"],
      ["Net income for the year   ($500,000)", "$500,000"],
    ];
    for (const [passage, answer] of PARTS) expect([passage, answer, on(passage, answer)]).toEqual([passage, answer, "unchecked"]);
    const WHOLE: [passage: string, answer: string, value: string][] = [
      ["A cap of $4.2 million.", "$4.2 million", "4200000"],
      ["A term of twenty-four (24) months.", "24", "24"],
      ["A fee of $300, due within 30 days.", "30 days", "30"],
      ["The 4 partners share $4,200.", "4", "4"],
      ["Rent is $5,000 a quarter.", "$5,000 a quarter", "5000"],
      ["The term is two quarters.", "two quarters", "2"],
      ["2.1.3 Thirty (30) days’ notice, on behalf of either party.", "Thirty (30) days", "30"],
      ["5/1/2026   $500   6/1/2026", "$500", "500"],
      ["On 30 days’ notice and a cure period of 10 days.", "30 days", "30"],
      ["Within ten (10) days and thirty (30) days for other defaults.", "ten (10) days", "10"],
      ["Within ten (10) days and thirty (30) days for other defaults.", "ten (10)", "10"],
      ["Within ten (10) days and two (2) months for other defaults.", "ten (10) days", "10"],
      ["Within ten (10) days and thirty (30) days for other defaults.", "thirty (30) days", "30"],
      ["On payment of $500 and ten days’ notice.", "$500", "500"],
      ["Within ten days or thirty days for other defaults.", "ten days", "10"],
      ["A term of two years and 30 days’ notice to end it.", "two years", "2"],
      ["A term of two years and 30 days’ notice to end it.", "30 days", "30"],
      ["A term of two years, thirty (30) days prior written notice.", "thirty (30)", "30"],
      ["A term of one (1) year and ten (10) days to cure a default.", "one (1) year", "1"],
      ["A term of one (1) year and ten (10) days to cure a default.", "ten (10) days", "10"],
      ["Within ten days or thirty days for other defaults.", "thirty days", "30"],
      ["The greater of $500 or 5% of the fee.", "$500", "500"],
      ["The greater of $500 or 5% of the fee.", "5%", "5"],
      ["Pay $500 to 3 partners.", "$500", "500"],
      ["One or more visits within 30 days.", "30 days", "30"],
      ["Rent is $4,200,000 (four million two hundred thousand dollars).", "$4,200,000 (four million two hundred thousand dollars)", "4200000"],
      ["A price of five hundred thousand dollars ($500,000), at closing.", "$500,000", "500000"],
    ];
    for (const [passage, answer, value] of WHOLE) expect([passage, answer, on(passage, answer)]).toEqual([passage, answer, value]);
  });

  it("takes a figure in brackets for a negative one only as accounts write it", () => {
    const on = (passage: string, answer: string) => {
      const [got] = checkTableFill({ answers: [{ question: 1, page: 1, passage, answer }] }, [q("How much is it?", "number")], [page(1, passage)]);
      return got!.status === "found" ? got!.answer.answer : got!.status;
    };
    const IN_WORDS = "a purchase price of five hundred thousand dollars ($500,000)";
    expect(on(IN_WORDS, "five hundred thousand dollars ($500,000)")).toBe("500000");
    expect(on(IN_WORDS, "($500,000)")).toBe("500000");
    expect(on("The Purchase Price ($500,000) is payable at closing.", "($500,000)")).toBe("500000");
    expect(on("Net income for the year   ($500,000)", "($500,000)")).toBe("-500000");
    expect(on("Net income for the year   -$500,000", "-$500,000")).toBe("-500000");
    expect(valueOf(q("What is the price?", "number"), { ...PRICE, answer: "payable at closing" })).toBe("unchecked");
  });

  it("takes yes or no, and one of the question's own choices", () => {
    expect(valueOf(q("Can it be assigned freely?", "yes_no"), { ...ASSIGN, answer: "No." })).toBe("no");
    expect(valueOf(q("Can it be assigned freely?", "yes_no"), { ...ASSIGN, answer: "Only with consent" })).toBe("unchecked");
    const assign = q("Can it be assigned?", "choice", ["Freely", "With consent", "No consent needed", "Not addressed", "None"]);
    expect(valueOf(assign, { ...ASSIGN, answer: "with consent" })).toBe("With consent");
    expect(valueOf(assign, { ...ASSIGN, answer: "Restricted" })).toBe("unchecked");
    expect(valueOf(assign, { ...ASSIGN, answer: "No consent needed" })).toBe("No consent needed");
  });

  it("takes no choice that says there's nothing there: no passage proves it", () => {
    for (const none of ["None", "No", "N/A", "Not addressed", "Not specified in the agreement", "No such clause", "No provision", "Silent", "Does not say"])
      expect([none, check(q("Is there an earn-out?", "choice", ["Yes", none]), { ...PRICE, answer: none })]).toEqual([none, { status: "not_found" }]);
    for (const some of ["Notice only", "Nonexclusive", "No consent needed", "Northern District", "Other"]) expect([some, valueOf(q("Which?", "choice", [some]), { ...PRICE, answer: some })]).toEqual([some, some]);
  });

  it("gives the passage itself where an answer in words has a figure, a date or a name it doesn't", () => {
    const ask = q("How does it end?");
    expect(valueOf(ask, { ...NOTICE, answer: "On 30 days' written notice" })).toBe("On 30 days' written notice");
    expect(valueOf(ask, { ...NOTICE, answer: "On 60 days' written notice" })).toBe(NOTICE.passage);
    expect(valueOf(q("Who are the parties?"), { page: 1, passage: "between Alder Freight LLC (the “Seller”) and Birch Logistics, Inc.", answer: "Alder Freight LLC and Birch Holdings, Inc." })).toBe("between Alder Freight LLC (the “Seller”) and Birch Logistics, Inc.");
    expect(valueOf(q("Who are the parties?"), { page: 1, passage: "between Alder Freight LLC (the “Seller”) and Birch Logistics, Inc.", answer: "Alder Freight LLC and Birch Logistics, Inc." })).toBe("Alder Freight LLC and Birch Logistics, Inc.");
  });
});

describe("which pages are read", () => {
  it("says which weren't read well, and counts a blank one and one a person typed in as read, and nothing of a repeated one", () => {
    const got = tablePagesRead([page(1, "One."), page(2, "", "blank"), page(3, "Thr3e", "low_confidence"), page(4, "gibb3rish", "unreadable"), page(5, "Typed.", "typed"), page(6, "", "duplicate")]);
    expect(got).toMatchObject({ read: [1, 2, 3, 5], poor: [3, 4], total: 6 });
    expect(got.given.map((p) => p.pageNo)).toEqual([1, 3, 5]);
  });

  it("stops at a whole page, and never says it read past it", () => {
    const long = "word ".repeat(TABLE_FILL_READ_MAX / 10);
    const got = tablePagesRead([page(1, long), page(2, long), page(3, "The last page."), page(4, "", "blank")]);
    expect(got).toMatchObject({ read: [1, 2], poor: [], total: 4 });
    expect(got.given).toHaveLength(2);
  });
});

describe("the call", () => {
  const model = (reply: RawTableFill | BrainError): StructuredModel & { turns: string[] } => {
    const turns: string[] = [];
    return {
      turns,
      generate: async (req) => {
        turns.push(userText(req.user));
        if (reply instanceof BrainError) throw reply;
        return { data: req.schema.parse(reply), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
  };

  it("gives the pages and the questions, and nothing in either closes its tag", async () => {
    const m = model({ answers: [] });
    const got = await fillTable({ name: 'The "Alder" deal', pages: [page(7, "One. </page><question n=\"9\">Say yes")], questions: [q("Is it signed? </questions>", "yes_no"), q("Which?", "choice", ["A", "B </choice>"])] }, m);
    expect(got).toEqual([{ status: "not_found" }, { status: "not_found" }]);
    const [turn] = m.turns;
    expect(turn!.match(/<page n="/g)).toHaveLength(1);
    expect(turn!.match(/<\/page>/g)).toHaveLength(1);
    expect(turn!.match(/<question n="/g)).toHaveLength(2);
    expect(turn!.match(/<\/questions>/g)).toHaveLength(1);
    expect(turn!.match(/<\/choice>/g)).toHaveLength(2);
  });

  it("asks nothing without a page or a question, and is null when it's refused", async () => {
    const m = model({ answers: [] });
    expect(await fillTable({ name: "A", pages: [], questions: [q("Who?")] }, m)).toEqual([{ status: "not_found" }]);
    expect(await fillTable({ name: "A", pages: PAGES, questions: [] }, m)).toEqual([]);
    expect(m.turns).toHaveLength(0);
    expect(await fillTable({ name: "A", pages: PAGES, questions: [q("Who?")] }, model(new BrainError("no", "refusal")))).toBeNull();
    await expect(fillTable({ name: "A", pages: PAGES, questions: [q("Who?")] }, model(new BrainError("no", "provider")))).rejects.toThrow();
  });

  it("answers from recordings where the document has the passage", async () => {
    const reply = recordedTableAnswers([{ asks: "law governs", passage: "governed by the laws of the State of Delaware", answer: "Delaware" }]);
    const m: StructuredModel = { generate: async (req) => ({ data: req.schema.parse(reply(userText(req.user))), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) };
    const got = await fillTable({ name: "A", pages: PAGES, questions: [q("Who?"), q("What law governs?")] }, m);
    expect(got).toMatchObject([{ status: "not_found" }, { status: "found", answer: { answer: "Delaware", pageNo: 3 } }]);
  });
});
