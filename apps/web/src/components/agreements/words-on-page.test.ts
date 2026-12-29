// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { wordsOnPage } from "./words-on-page";

const page = (html: string) => {
  document.body.innerHTML = `<article>${html}</article>`;
  return document.querySelector("article")!;
};
const found = (html: string, quote: string) => wordsOnPage(page(html), quote)?.toString() ?? null;
afterEach(() => {
  document.body.innerHTML = "";
});

describe("words quoted from an agreement, on its page", () => {
  it("are found whatever the marks and spaces between them", () => {
    expect(found("<p>We ask for a <strong>retainer</strong> of\n  $5,000, held in trust.</p>", "a retainer of $5,000")).toBe("a retainer of\n  $5,000");
  });

  it("are found across lines and paragraphs", () => {
    expect(found("<h2>Fees</h2><p>We bill monthly.<br>Each is due in 30 days.</p>", "Fees\nWe bill monthly.\nEach is due")).toBe("FeesWe bill monthly.Each is due");
    // Two blocks don't run together into a word that isn't there.
    expect(found("<p>on</p><p>going</p>", "ongoing")).toBeNull();
  });

  it("are found around a blank, however the page draws it", () => {
    expect(found("<p>We bill <span>Fee.HourlyRate</span> per hour.</p>", "We bill [Fee.HourlyRate] per hour.")).toBe("We bill Fee.HourlyRate per hour.");
    expect(found("<p>We bill <span>Hourly rate</span> per hour.</p>", "We bill [Fee.HourlyRate] per hour.")).toBe("We bill Hourly rate per hour.");
    expect(found("<p>Signed</p>", "[Fee.HourlyRate]")).toBeNull();
  });

  it("are found in a fee table, whose cells Spector reads with bars between them", () => {
    const table = "<table><tr><th><div>Lease review</div><div>Two rounds</div></th><td>Flat fee</td><td>$2,500.00</td></tr><tr><th>Total</th><td>$2,500.00</td></tr></table>";
    expect(found(table, "Lease review | Two rounds | Flat fee | $2,500.00")).toBe("Lease reviewTwo roundsFlat fee$2,500.00");
    expect(found(table, "Total | $2,500.00")).toBe("Total$2,500.00");
    expect(found(table, "Total | $9.00")).toBeNull();
    expect(found("<p>Either A | B applies.</p>", "Either A | B applies.")).toBe("Either A | B applies.");
  });

  it("are looked for in what's shown: the editor stays under the preview", () => {
    const at = wordsOnPage(page("<div hidden><p>Either side may end it.</p></div><div id='shown'><p>Either side may end it.</p></div>"), "Either side may end it.");
    expect(at!.startContainer.parentElement!.closest("#shown")).not.toBeNull();
  });

  it("read as written, not as a pattern, and are said not to be there when they aren't", () => {
    expect(found("<p>Fees (if any) are $450.</p>", "(if any) are $450.")).toBe("(if any) are $450.");
    expect(found("<p>Fees are due.</p>", "Fees were due")).toBeNull();
    expect(found("<p>Fees are due.</p>", "  ")).toBeNull();
  });
});
