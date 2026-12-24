import Link from "next/link";
import { Checks, CourtSaid, Dates, Part, Ref, Row } from "./parts";
import { Volumes } from "./volumes";

/*
 * Every fact about the case was read in the order itself (Document 54, June 22, 2023) and every one about the ABA's
 * opinion in the opinion (July 29, 2024), on 2026-12-22. The people sanctioned are private individuals: the post names the case, not them.
 */
export const ORDER = "https://www.nhd.uscourts.gov/sites/default/files/pdf/Mata-v-Avianca-sanctions-order.PDF";
export const ABA_512 = "https://www.lawnext.com/wp-content/uploads/2024/07/aba-formal-opinion-512.pdf";

const Mata = () => <i className="font-serif">Mata v. Avianca</i>;
const Case = ({ children }: { children: string }) => <i className="font-serif">{children}</i>;

export function CheckAiCitations() {
  return (
    <>
      <Row
        sources={[
          {
            n: 1,
            body: (
              <>
                <i>Mata v. Avianca, Inc.</i>, 678 F. Supp. 3d 443 (S.D.N.Y. 2023). Page numbers here are the <a href={ORDER}>order&rsquo;s own</a>: 5 and 14.
              </>
            ),
          },
        ]}
      >
        <p>
          In March 2023 an airline&rsquo;s lawyers wrote to a federal judge in Manhattan with an odd complaint. They had read the other side&rsquo;s brief, gone to look up its cases, and couldn&rsquo;t find most of them.
        </p>
        <p>
          They hadn&rsquo;t missed anything. Six of the opinions had been written by ChatGPT.
          <Ref n={1} /> They had case names, citations and the names of real judges. What they didn&rsquo;t have was a place on the shelf.
        </p>
      </Row>

      <Part id="real-page" title="A real page in a real book">
        <Row
          sources={[
            { n: 2, body: "Order at 11 to 14. The court looked up the reporter citation and docket number of each opinion said to come from a federal court." },
          ]}
        >
          <p>
            A made-up citation rarely points at nothing. Reporters are thick, and a volume and page picked at random will usually land inside somebody&rsquo;s case. So the court did what a careful cite checker does. It opened each book to the page and read what was there.
            <Ref n={2} />
          </p>
        </Row>
        <div className="mt-10 mb-10 md:mb-12">
          <Volumes />
        </div>
        <Row sources={[{ n: 3, body: "Order at 13, on In re Rimstat, Ltd., 212 F.3d 1039 (7th Cir. 2000)." }]}>
          <p>
            Checking that a citation leads somewhere isn&rsquo;t enough, then. It has to lead to <em>your</em> case. And a real case can still be the wrong one: one of the invented opinions cited <Case>In re Rimstat</Case> on the bankruptcy stay. <Case>Rimstat</Case> exists. It&rsquo;s about sanctioning lawyers for misconduct.
            <Ref n={3} />
          </p>
        </Row>
      </Part>

      <Part id="asking-again" title="Asking the chatbot again">
        <Row sources={[{ n: 4, body: "Order at 19 to 20, and Appendix B, which reproduces the screenshots." }]}>
          <p>
            One of the lawyers did ask ChatGPT whether a case was real. It said the case &ldquo;does indeed exist&rdquo; and could be found on Westlaw and LexisNexis.
            <Ref n={4} />
          </p>
          <p>
            That answer came from the same place as the case. A language model that has written a convincing opinion can write a convincing assurance too. A check only counts if it goes to something outside the tool: the reporter, the court&rsquo;s docket, or a research database you open yourself.
          </p>
        </Row>
      </Part>

      <Part id="chances" title="The chances to stop">
        <Row sources={[{ n: 5, body: "Order at 2, 5, 7, 19 and 34." }]}>
          <p>
            The filing was the first mistake, and it might have been a small one. The judge wrote that if the lawyers had come clean soon after they were challenged, the record &ldquo;would look quite different.&rdquo;
            <Ref n={5} /> They were challenged more than once.
          </p>
        </Row>
        <Dates
          rows={[
            { when: "March 1", what: "The brief is filed, citing the invented opinions." },
            { when: "March 15", what: "The airline’s reply says most of the cases can’t be located, and lists seven by name." },
            { when: "April 11", what: "The judge, who couldn’t find them either, orders copies of the opinions." },
            { when: "April 25", what: "Copies arrive. They are excerpts, and ChatGPT wrote them too. Nobody says so." },
            { when: "May 25", what: "With sanctions now threatened, the lawyers acknowledge for the first time where the cases came from." },
            { when: "June 22", what: "The two lawyers and their firm are ordered to pay $5,000, and to write to their client and to every judge named as the author of an opinion that judge never wrote.", last: true },
          ]}
        />
        <CourtSaid where="Judge P. Kevin Castel, order at 1">
          &ldquo;[T]here is nothing inherently improper about using a reliable artificial intelligence tool for assistance. But existing rules impose a gatekeeping role on attorneys to ensure the accuracy of their filings.&rdquo;
        </CourtSaid>
      </Part>

      <Part id="six-checks" title="Six checks, in order">
        <Row>
          <p>Do them in this order for every authority in the brief, whoever or whatever drafted it. The early ones are quick, and a case that fails one doesn&rsquo;t need the rest.</p>
        </Row>
        <Checks
          title="Before you file"
          rows={[
            { do: "Look it up by its citation", how: "Go to the volume and page, not the name. A search for a name can turn up a different case that sounds right.", catches: "cases that don’t exist." },
            { do: "Match the name, the court and the year", how: "All three, against the first page of the opinion. If one is off, find out why before you go on.", catches: "a real page that belongs to someone else’s case." },
            { do: "Read every quotation against the opinion", how: "Word by word, including what an ellipsis leaves out. Look at who is speaking: the majority, a dissent, or a party the court is describing.", catches: "quotes that were tidied up, or never written." },
            { do: "Turn to the page you cited", how: "The passage should be on it. If it’s two pages later, fix the pin cite now.", catches: "wrong pages, which cost you the reader’s trust." },
            { do: "Ask whether it holds what you say it holds", how: "Read enough around the passage to answer. This is the check that takes judgment, and it’s the one to give the most time.", catches: "real cases cited for the wrong point." },
            { do: "Check that it’s still good law", how: "Run it through your citator, and read the negative treatment rather than the flag.", catches: "cases that were reversed, overruled or narrowed." },
          ]}
        />
        <div className="mt-12">
          <Row>
            <p>
              Our free <Link href="/citation-checker">citation checker</Link> does the first two. Paste in the brief and it opens each volume, up to about 2019, and shows you whose case is on the page.
            </p>
          </Row>
        </div>
      </Part>

      <Part id="who-checks" title="Who has to check">
        <Row
          sources={[
            {
              n: 6,
              body: (
                <>
                  ABA Comm. on Ethics &amp; Pro. Resp., <a href={ABA_512}>Formal Op. 512</a> (2024), at 4 and 10. ABA opinions interpret the Model Rules. Your state&rsquo;s rules, and your judge&rsquo;s standing orders, are what bind you.
                </>
              ),
            },
            {
              n: 7,
              body: (
                <>
                  <a href="https://www.law.cornell.edu/rules/frcp/rule_11">Fed. R. Civ. P. 11(b) and (c)(1)</a>. Order at 31.
                </>
              ),
            },
          ]}
        >
          <p>
            You do. In 2024 the American Bar Association said how much checking an AI tool needs depends on the tool and the job. For anything going to a court, it told lawyers to review the citations and the analysis, and to correct what&rsquo;s wrong, including controlling authority that was left out.
            <Ref n={6} />
          </p>
          <p>
            Signing someone else&rsquo;s research doesn&rsquo;t change that. In <Mata />, the lawyer who signed the brief hadn&rsquo;t done the research, and was sanctioned along with the one who had. The firm was responsible for both.
            <Ref n={7} />
          </p>
        </Row>
      </Part>

      <Part id="spector" title="What Spector does here">
        <Row>
          <p>
            We make software that runs these checks, so read this part with that in mind. <Link href="/product/verify">Verify</Link> looks up each citation among published opinions. It compares the name, court and year, sets your quotation beside the court&rsquo;s words, and shows you the passage your point rests on. When it can&rsquo;t find a case, it says so and leaves the citation marked unverified.
          </p>
          <p>It isn&rsquo;t a citator, so the sixth check stays with the one you use now. The fifth stays with you. Spector can put the right page in front of you, and you still have to read it.</p>
        </Row>
        <p className="mt-12 max-w-[640px] border-t border-line-strong pt-5 text-[14.5px] leading-6 text-muted">This article is general information for lawyers, not legal advice. If something in it turns out to be wrong, we&rsquo;ll correct it here and say what changed.</p>
      </Part>
    </>
  );
}
