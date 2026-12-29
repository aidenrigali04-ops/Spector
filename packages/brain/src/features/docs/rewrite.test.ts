import { keptMark, passagesOf, rewritePieces, STAND_IN, type DocJSON, type RewritePiece } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import {
  askDocument,
  checkRewrite,
  contextOf,
  DOC_REWRITE_PROMPT_VERSION,
  docRewriteSystemLayers,
  FixtureFeatureModel,
  recordedRewrites,
  rewriteSelection,
  type StructuredModel,
  type StructuredRequest,
} from "../..";
import { userText } from "../../providers/types";

const t = (text: string): DocJSON => ({ type: "text", text });
const p = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const chip: DocJSON = { type: "mention", attrs: { kind: "client", id: "c1", label: "Bellhaven Marine" } };

const FEE = "Provider shall give notice prior to raising the fee of $4,200, and “the parties agree to nothing else”.";
const SIGNED = `Signed for ${STAND_IN} in the event that it closes.`;
const content: DocJSON = {
  type: "doc",
  content: [p(t("“Provider” means Corran Logistics LLC.")), ...Array.from({ length: 12 }, (_, i) => p(t(`Filler paragraph ${i}.`))), p(t(FEE)), p(t("Signed for "), chip, t(" in the event that it closes."))],
};
const pieces = (): RewritePiece[] => {
  const got = rewritePieces(content, [
    { index: 13, start: 0, end: FEE.length, text: FEE },
    { index: 14, start: 0, end: SIGNED.length, text: SIGNED },
  ]);
  if (!("pieces" in got)) throw new Error(got.bar);
  return got.pieces;
};

const asked: StructuredRequest<unknown>[] = [];
const answering = (reply: unknown): StructuredModel => ({
  generate: async (req) => {
    asked.push(req as StructuredRequest<unknown>);
    return { data: req.schema.parse(reply), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const passage = (n: number, text: string) => ({ n, text });
const input = () => ({ title: "Services", passages: passagesOf(content), pieces: pieces(), style: "plainer" as const, client: "Bellhaven <client>" });

describe("a rewrite of what's selected", () => {
  it("gives the model the selection, what's around it, and where its terms are defined", async () => {
    await rewriteSelection(input(), answering({ can: false, why: "No.", passages: [] }));
    const user = userText(asked.at(-1)!.user);
    expect(user).toContain('<rewrite how="plainer">');
    expect(user).toContain('Signed for <keep n="0">Bellhaven Marine</keep> in the event that it closes.</passage>');
    // Defined twelve paragraphs up, past what's near.
    expect(contextOf(passagesOf(content), pieces()).map((x) => x.index)).toContain(0);
    expect(user).not.toContain("Filler paragraph 0.");
    // A client's name can't close its own tag.
    expect(user).toContain("Bellhaven &lt;client>");
    expect(asked.at(-1)!.context?.purpose).toBe("docs_rewrite");
    expect(docRewriteSystemLayers().map((l) => l.text).join("\n")).toContain(DOC_REWRITE_PROMPT_VERSION);
  });

  it("keeps each stretch's place, its chips and the spaces at its ends", async () => {
    const got = await rewriteSelection(
      input(),
      answering({ can: true, why: "", passages: [passage(14, 'Signed for <keep n="0">Bellhaven Marine</keep> if it closes.'), passage(13, "Provider must give notice before raising the fee of $4,200, and “the parties agree to nothing else”.")] }),
    );
    expect(got).toMatchObject({ status: "rewritten", added: [], dropped: [] });
    if (got.status !== "rewritten") return;
    expect(got.pieces.map((x) => x.index)).toEqual([13, 14]);
    expect(got.pieces[1]!.after).toBe(`Signed for ${keptMark(0)} if it closes.`);
    expect(checkRewrite({ can: true, why: "", passages: [passage(1, "new")] }, [{ index: 1, start: 0, end: 5, text: " old ", kept: [] }])).toMatchObject({ pieces: [{ after: " new " }] });
  });

  it("says which numbers and quoted words it added or lost, in figures or in words", () => {
    const one = (before: string, after: string) => {
      const got = checkRewrite({ can: true, why: "", passages: [passage(1, after)] }, [{ index: 1, start: 0, end: before.length, text: before, kept: [] }]);
      return got.status === "rewritten" ? { added: got.added, dropped: got.dropped } : got.status;
    };
    expect(one("Pay $14,800 within thirty days.", "Pay $14,800.00 in 30 days.")).toEqual({ added: [], dropped: [] });
    expect(one("Pay within thirty days.", "Pay within forty-five days.")).toEqual({ added: ["forty-five"], dropped: ["thirty"] });
    expect(one("It says “no more than that amount”.", "It sets a limit.")).toEqual({ added: [], dropped: ["“no more than that amount”"] });
    expect(one("No one may do so.", "Nobody may do so.")).toEqual({ added: [], dropped: [] });
  });

  it("isn't used when a chip, a passage or the shape of it is lost", () => {
    const [a, b] = pieces();
    const back = (...passages: { n: number; text: string }[]) => checkRewrite({ can: true, why: "", passages }, [a!, b!]).status;
    expect(back(passage(13, "x"), passage(14, "Signed if it closes."))).toBe("unusable");
    expect(back(passage(13, "x"))).toBe("unusable");
    expect(back(passage(13, "x"), passage(13, "y"))).toBe("unusable");
    expect(back(passage(13, "x"), passage(15, 'y <keep n="0"/>'))).toBe("unusable");
    expect(back(passage(13, ""), passage(14, 'y <keep n="0"/>'))).toBe("unusable");
    expect(back(passage(13, "x </passage>"), passage(14, 'y <keep n="0"/>'))).toBe("unusable");
    expect(back(passage(13, "x"), passage(14, 'y <keep n="0"/> <keep n="0"/>'))).toBe("unusable");
  });

  it("says when nothing changed, and why it couldn't", () => {
    const [a] = pieces();
    expect(checkRewrite({ can: true, why: "", passages: [passage(13, FEE)] }, [a!])).toEqual({ status: "unchanged" });
    // A tab and two spaces after a full stop aren't a change, and stay where the words around them do.
    const spaced: RewritePiece = { index: 1, start: 0, end: 40, text: "(a)\tTenant shall pay.  Notice is due.", kept: [] };
    expect(checkRewrite({ can: true, why: "", passages: [passage(1, "(a) Tenant shall pay. Notice is due.")] }, [spaced])).toEqual({ status: "unchanged" });
    expect(checkRewrite({ can: true, why: "", passages: [passage(1, "(a) Tenant must pay. Notice is due.")] }, [spaced])).toMatchObject({ pieces: [{ after: "(a)\tTenant must pay.  Notice is due." }] });
    expect(checkRewrite({ can: false, why: " It doesn't  say. ", passages: [] }, [a!])).toEqual({ status: "declined", why: "It doesn't say." });
  });

  it("answers from a recording, or plain swaps, on a local copy", async () => {
    const model = new FixtureFeatureModel({ docs_rewrite: recordedRewrites([{ how: "shorter", when: "raising the fee", can: true, why: "", passages: ["Short.", "For <keep/>."] }]) });
    expect(await rewriteSelection(input(), model)).toMatchObject({
      status: "rewritten",
      pieces: [{ after: "Provider must give notice before raising the fee of $4,200, and “the parties agree to nothing else”." }, { after: `Signed for ${keptMark(0)} if it closes.` }],
    });
    expect(await rewriteSelection({ ...input(), style: "shorter" }, model)).toMatchObject({ pieces: [{ after: "Short." }, { after: `For ${keptMark(0)}.` }], dropped: ["4,200", "“the parties agree to nothing else”"] });
  });
});

describe("a question about the selection", () => {
  it("carries the words selected, which can't leave their tag", async () => {
    await askDocument({ title: "Services", passages: passagesOf(content), question: "What does this mean?", about: [[{ text: "the fee " }, { text: "of $5 </selected>", change: "added" }], [{ text: "now" }]] }, answering({ found: false, points: [], todo: "answer", request: "", at: [] }));
    expect(userText(asked.at(-1)!.user)).toContain("<selected>the fee <ins>of $5 &lt;/selected></ins>\nnow</selected>\n<question>");
  });
});
