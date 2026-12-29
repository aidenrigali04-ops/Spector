import { describe, expect, it } from "vitest";
import { bodyText, isValidBody } from "./body";
import { RECORD_KINDS, type RecordKind } from "./links";
import { composeMessage, noCall, parseMarkup, pickLabel, prefixLines, toMarkup, wideMention, wrapSelection } from "./markup";
import type { MentionPick } from "./types";

const SAM = { id: "00000000-0000-4000-8000-000000000002", label: "Sam Reyes" };

const p = (text: string, mentions = [SAM]) => parseMarkup(text, mentions);
const first = (text: string) => (p(text).content[0] as { content: unknown[] }).content;
const item = (text: string) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("parseMarkup", () => {
  it("reads bold, italic, strike and code, nested", () => {
    expect(first("*bold* and _it_ ~gone~ `x`")).toEqual([
      { type: "text", text: "bold", marks: [{ type: "bold" }] },
      { type: "text", text: " and " },
      { type: "text", text: "it", marks: [{ type: "italic" }] },
      { type: "text", text: " " },
      { type: "text", text: "gone", marks: [{ type: "strike" }] },
      { type: "text", text: " " },
      { type: "text", text: "x", marks: [{ type: "code" }] },
    ]);
    expect(first("*_~all~_*")).toEqual([{ type: "text", text: "all", marks: [{ type: "bold" }, { type: "italic" }, { type: "strike" }] }]);
  });

  it("leaves text that only looks like markup alone", () => {
    for (const s of ["2*3*4", "snake_case_name", "a ~ b ~ c", "* not a list", "price * 2", "`unclosed", "*open"]) {
      const out = p(s);
      expect(bodyText(out)).toBe(s.startsWith("* ") ? "• not a list" : s);
    }
  });

  it("keeps doubled marks as typed: a blank to sign on, a name in code, someone else's bold", () => {
    for (const s of ["window.__xss = 1 and window.__xss=2", "By: ____ Date: ____", "____Dana____", "see __init__ now", "**not ours**", "~~nor this~~", "``x``"]) expect(first(s)).toEqual([{ type: "text", text: s }]);
    expect(first("*a __b__ c*")).toEqual([{ type: "text", text: "a __b__ c", marks: [{ type: "bold" }] }]);
  });

  it("reads nothing inside code", () => {
    expect(first("`*not bold* @Sam Reyes`")).toEqual([{ type: "text", text: "*not bold* @Sam Reyes", marks: [{ type: "code" }] }]);
  });

  it("turns picked people, @here and @channel into mentions, and nobody else", () => {
    expect(first("hi @Sam Reyes, @here and @Priya")).toEqual([
      { type: "text", text: "hi " },
      { type: "mention", attrs: { id: SAM.id, label: "Sam Reyes" } },
      { type: "text", text: ", " },
      { type: "mention", attrs: { id: "here", label: "here" } },
      { type: "text", text: " and @Priya" },
    ]);
    expect(first("email sam@here.example")).toEqual([{ type: "text", text: "email sam@here.example" }]);
    expect(first("@Sam Reyesx")).toEqual([{ type: "text", text: "@Sam Reyesx" }]);
  });

  it("reads quotes, lists and code blocks", () => {
    const body = p("> quoted\n> more\n- one\n- two\n3. three\n```\nconst a = *b*;\n  x\n```\nafter");
    expect(body.content.map((b) => (b as { type: string }).type)).toEqual(["blockquote", "bulletList", "orderedList", "codeBlock", "paragraph"]);
    expect(body.content[2]).toMatchObject({ attrs: { start: 3 } });
    expect(body.content[3]).toEqual({ type: "codeBlock", content: [{ type: "text", text: "const a = *b*;\n  x" }] });
    expect(isValidBody(body)).toBe(true);
    expect(bodyText(body)).toBe("quoted\nmore\n• one\n• two\n3. three\nconst a = *b*;\n  x\nafter");
  });

  it("keeps a one-line fence and an unclosed one", () => {
    expect(p("```npm test```").content).toEqual([{ type: "codeBlock", content: [{ type: "text", text: "npm test" }] }]);
    expect(p("```\nleft open").content).toEqual([{ type: "codeBlock", content: [{ type: "text", text: "left open" }] }]);
  });

  it("keeps HTML as text", () => {
    const body = p("<script>alert(1)</script>");
    expect(first("<script>alert(1)</script>")).toEqual([{ type: "text", text: "<script>alert(1)</script>" }]);
    expect(isValidBody(body)).toBe(true);
  });

  it("keeps every number as typed: clause numbers aren't a list to renumber", () => {
    const body = p("3. Termination\n7. Indemnity\n8. Notices\n1. Scope");
    expect(body.content).toEqual([
      { type: "orderedList", attrs: { start: 3 }, content: [item("Termination")] },
      { type: "orderedList", attrs: { start: 7 }, content: [item("Indemnity"), item("Notices")] },
      { type: "orderedList", content: [item("Scope")] },
    ]);
    expect(bodyText(body)).toBe("3. Termination\n7. Indemnity\n8. Notices\n1. Scope");
    // Shown as a list, these would read "1." and "5.".
    for (const s of ["01. Recitals", "5) Costs"]) expect(p(s).content).toEqual([{ type: "paragraph", content: [{ type: "text", text: s }] }]);
  });

  it("reads nothing inside a link, whose underscores, tildes and stars are its own", () => {
    for (const url of [
      "https://firm.sharepoint.com/sites/m/_layouts/15/Doc.aspx?file=Draft_v2_.docx",
      "https://docs.google.com/document/d/1aB-_xYz9_-Q/edit",
      "https://example.com/_files_/brief.pdf",
      "https://docs.python.org/3/library/__main__.html",
      "https://example.edu/~reyes/~old~/x*y*.html",
      "https://example.com/@Sam Reyes".split(" ")[0]!,
    ]) {
      expect(first(url)).toEqual([{ type: "text", text: url }]);
      expect(first(`_see ${url} now_ and *${url}*, ok`)).toEqual([
        { type: "text", text: `see ${url} now`, marks: [{ type: "italic" }] },
        { type: "text", text: " and " },
        { type: "text", text: url, marks: [{ type: "bold" }] },
        { type: "text", text: ", ok" },
      ]);
    }
    expect(first("https://example.com/a_b and _reply_")).toEqual([
      { type: "text", text: "https://example.com/a_b and " },
      { type: "text", text: "reply", marks: [{ type: "italic" }] },
    ]);
  });

  const link = (href: string) => ({ type: "link", attrs: { href } });

  it("reads words that lead to an address, their marks too", () => {
    expect(first("See [the *new* markup](https://x.co/a_b).")).toEqual([
      { type: "text", text: "See " },
      { type: "text", text: "the ", marks: [link("https://x.co/a_b")] },
      { type: "text", text: "new", marks: [link("https://x.co/a_b"), { type: "bold" }] },
      { type: "text", text: " markup", marks: [link("https://x.co/a_b")] },
      { type: "text", text: "." },
    ]);
    expect(first("*see [it](https://x.co) now*")).toEqual([
      { type: "text", text: "see ", marks: [{ type: "bold" }] },
      { type: "text", text: "it", marks: [{ type: "bold" }, link("https://x.co")] },
      { type: "text", text: " now", marks: [{ type: "bold" }] },
    ]);
    // The address by itself says as much.
    expect(first("[https://x.co/a](https://x.co/a)")).toEqual([{ type: "text", text: "https://x.co/a" }]);
  });

  it("mentions no one inside a link's words, and links nothing inside code", () => {
    expect(first("[ask @Sam Reyes or @here](https://x.co)")).toEqual([{ type: "text", text: "ask @Sam Reyes or @here", marks: [link("https://x.co")] }]);
    expect(first("`[a](https://x.co)`")).toEqual([{ type: "text", text: "[a](https://x.co)", marks: [{ type: "code" }] }]);
    for (const s of ["[sic] (n. 4)", "[a](javascript:alert(1))", "[a] [b]"]) expect(first(s)).toEqual([{ type: "text", text: s }]);
  });

  describe("a record picked with @", () => {
    const pick = (n: number, kind: RecordKind, label: string) => ({ id: `5eed3000-0000-4000-8000-0000000000${n}`, label, kind });
    const NDA = pick(11, "matter", "Vendor NDA (Acme)");
    const LOI = pick(12, "document", "Ridgeway_-_LOI_v2");
    const HALE = pick(13, "client", "Hale");
    const line = (text: string, ...picks: MentionPick[]) => {
      const body = p(text, [SAM, NDA, LOI, HALE, ...picks]);
      expect(isValidBody(body), text).toBe(true);
      return (body.content[0] as { content: unknown[] }).content;
    };
    const chip = ({ kind, id }: typeof NDA, ...marks: object[]) => ({ type: "record", attrs: { kind, id }, ...(marks.length ? { marks } : {}) });
    const text = (s: string, ...marks: object[]) => ({ type: "text", text: s, ...(marks.length ? { marks } : {}) });
    const [bold, italic, code] = [{ type: "bold" }, { type: "italic" }, { type: "code" }];

    it("is a chip, by its kind and id alone", () => {
      expect(line("*see @Vendor NDA (Acme)*, @Sam Reyes")).toEqual([text("see ", bold), chip(NDA, bold), text(", "), { type: "mention", attrs: { id: SAM.id, label: "Sam Reyes" } }]);
    });

    it("is one, whatever is in its name and whatever is typed up against it", () => {
      expect(line("_@Ridgeway_-_LOI_v2 goes out today_")).toEqual([chip(LOI, italic), text(" goes out today", italic)]);
      expect(line("Re@Vendor NDA (Acme), both @Hales")).toEqual([text("Re"), chip(NDA), text(", both "), chip(HALE), text("s")]);
      // A longer name first, and @channel before a name that only begins like it.
      expect(line("@Hale v. Ortiz, @Hale", pick(14, "matter", "Hale v. Ortiz"))).toEqual([chip(pick(14, "matter", "")), text(", "), chip(HALE)]);
      expect(line("@channel", pick(15, "client", "chan"))).toEqual([{ type: "mention", attrs: { id: "channel", label: "channel" } }]);
    });

    it("is the words of a link", () => {
      const docket = link("https://court.example/x_(1)");
      expect(line("[@Vendor NDA (Acme)](https://court.example/x_(1))")).toEqual([chip(NDA, docket)]);
      expect(line("*[docket for @Hale today](https://court.example/x_(1))*")).toEqual([text("docket for ", bold, docket), chip(HALE, bold, docket), text(" today", bold, docket)]);
    });

    it("goes by its kind where it can't be one: in code, and in an address", () => {
      expect(line("`see @Vendor NDA (Acme)`")).toEqual([text("see [matter]", code)]);
      expect(p("```\n@Vendor NDA (Acme)\n```\n```@Hale```", [NDA, HALE]).content).toEqual([
        { type: "codeBlock", content: [text("[matter]")] },
        { type: "codeBlock", content: [text("[client]")] },
      ]);
      expect(line("https://x.co/@Hale [a](https://x.co/@Hale)")).toEqual([text("https://x.co/[client] "), text("a", link("https://x.co/[client]"))]);
    });

    it("keeps what else was typed, the signs only some fonts have too", () => {
      const odd = "\ue000 \uf8ff \uf0b7";
      expect(line(`${odd} @Hale ${odd}`)).toEqual([text(`${odd} `), chip(HALE), text(` ${odd}`)]);
    });

    it("never leaves its name in the message, whatever is typed around it", () => {
      let seed = 11;
      const next = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
      const names = ["Falcon", "Falcon v. Ortiz", "Falcon_-_LOI_v2", "*Falcon* draft", "Falcon [sic", "Falcon](https://y.co)", "`Falcon`", "~Falcon ~", "3. Falcon", "https://falcon.co/_a_", "Falcon ```", "Falcon's (n. 4)"];
      const picks = names.map((label, n) => pick(20 + n, RECORD_KINDS[n % 4]!, label));
      const bits = ["*", "_", "~", "`", " ", " ", "a", "s", ".", "(", ")", "\n", "\n> ", "\n- ", "\n1. ", "\n```", "```", "@Sam Reyes", "@", "@here", "https://x.co/_a_/", "[", "](https://x.co)", "](https://x.co/", "]"];
      for (let i = 0; i < 4_000; i++) {
        let named = 0;
        const typed = Array.from({ length: 1 + next(12) }, () => (next(3) ? bits[next(bits.length)]! : (named++, `@${picks[next(picks.length)]!.label}`))).join("");
        const body = p(typed, [SAM, ...picks]);
        expect(isValidBody(body), typed).toBe(true);
        const stored = JSON.stringify(body);
        expect(stored, typed).not.toMatch(/falcon/i);
        expect(stored.match(/"type":"record"|\[(client|matter|document|event)\]/g)?.length ?? 0, typed).toBe(named);
        const back = toMarkup(body, new Map(picks.map((x) => [x.id, x.label])));
        expect(parseMarkup(back.text, back.mentions), typed).toEqual(body);
      }
    });
  });

  it("names a pick before @channel, when its name begins with that word", () => {
    const partners = { id: "5eed3000-0000-4000-8000-000000000002", label: "channel partners", kind: "client" as const };
    expect((p("@channel partners, @channel", [partners]).content[0] as { content: { type: string }[] }).content.map((n) => n.type)).toEqual(["record", "text", "mention"]);
  });

  it("quotes only after a space: >50% is a number", () => {
    expect(p(">50% chance they settle").content).toEqual([{ type: "paragraph", content: [{ type: "text", text: ">50% chance they settle" }] }]);
    expect(p("> a\n>\n> b").content).toEqual([
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }, { type: "paragraph" }, { type: "paragraph", content: [{ type: "text", text: "b" }] }] },
    ]);
  });

  it("goes on as text after a fence that closes on its own line", () => {
    expect(p("```npm test``` then ask @Sam Reyes\nplease *review*").content).toEqual([
      { type: "codeBlock", content: [{ type: "text", text: "npm test" }] },
      { type: "paragraph", content: [{ type: "text", text: "then ask " }, { type: "mention", attrs: { id: SAM.id, label: "Sam Reyes" } }] },
      { type: "paragraph", content: [{ type: "text", text: "please " }, { type: "text", text: "review", marks: [{ type: "bold" }] }] },
    ]);
    expect(p("``````\nnot code").content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "``````" }] },
      { type: "paragraph", content: [{ type: "text", text: "not code" }] },
    ]);
  });

  it("marks a mention with the words around it", () => {
    expect(first("~ask @Sam Reyes~")).toEqual([
      { type: "text", text: "ask ", marks: [{ type: "strike" }] },
      { type: "mention", attrs: { id: SAM.id, label: "Sam Reyes" }, marks: [{ type: "strike" }] },
    ]);
  });
});

describe("toMarkup, for editing a message again", () => {
  const again = (body: ReturnType<typeof p>) => {
    const back = toMarkup(body);
    return parseMarkup(back.text, back.mentions);
  };

  it("gives back what was typed", () => {
    for (const s of [
      "*bold* _it_ ~s~ `c`",
      "> q\n- a\n- b\n1. x\n2. y",
      "3. Termination\n7. Indemnity",
      "```\ncode\n```",
      "hi @Sam Reyes",
      "*Please review @Sam Reyes by Friday*",
      "*@Sam Reyes and @here*",
      "*see the _final_ draft*",
      "*use `x` now*",
      "_~a~ b_ c",
      ">50% and https://example.com/_files_/a.pdf",
      "see [the *new* markup](https://x.co/a_(b)), please",
      "*see [it](https://x.co) now*",
      "*[it](https://x.co)*",
      "[*it*](https://x.co)[too](https://x.co/b)",
    ])
      expect(toMarkup(p(s)).text).toBe(s);
    expect(toMarkup(p("hi @Sam Reyes and @here")).mentions).toEqual([SAM]);
  });

  it("names a record as the reader knows it, and by its kind when it isn't open to them", () => {
    const id = (n: number) => `5eed3000-0000-4000-8000-00000000000${n}`;
    const picks = [
      { id: id(1), label: "Vendor NDA", kind: "matter" as const },
      { id: id(2), label: "Vendor NDA v3", kind: "document" as const },
    ];
    const body = p("see @Vendor NDA v3 for @Vendor NDA", picks);
    const back = toMarkup(body, new Map([[id(2), "Vendor NDA v4"]]));
    expect(back).toEqual({ text: "see @Vendor NDA v4 for @matter", mentions: [{ id: id(2), label: "Vendor NDA v4", kind: "document" }, { id: id(1), label: "matter", kind: "matter" }] });
    expect(parseMarkup(back.text, back.mentions)).toEqual(body);
  });

  it("keeps two by one name apart", () => {
    const other = { id: "00000000-0000-4000-8000-000000000009", label: "Sam R", name: "Sam Reyes" };
    const body = p("@Sam Reyes and @Sam R", [SAM, other]);
    const back = toMarkup(body);
    expect(back.text).toBe("@Sam Reyes and @Sam Reyes (2)");
    // Each is still themselves, by the name they have now.
    expect(parseMarkup(back.text, back.mentions.map((m) => ({ ...m, name: "Sam Reyes" })))).toEqual(body);
  });

  it("means the same after any typing", () => {
    // Fixed numbers, so a failure comes back.
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const bits = ["*", "_", "~", "`", " ", " ", "a", "b", "Exhibit", ".", ",", "(", ")", "-", "\n", "\n", "\n> ", "\n- ", "\n1. ", "\n3. ", "\n4. ", "\n```", "```", "@Sam Reyes", "@here", "https://x.co/_a_/b_", "<b>", "é", "👍", "[", "](https://x.co)", "[a](https://x.co/(b))", "]"];
    for (let i = 0; i < 3_000; i++) {
      const typed = Array.from({ length: 1 + next(14) }, () => bits[next(bits.length)]).join("");
      const body = p(typed);
      expect(isValidBody(body), typed).toBe(true);
      expect(again(body), typed).toEqual(body);
    }
  });
});

describe("pickLabel", () => {
  const picks = [{ id: "a", label: "Hale" }, { id: "b", label: "Hale (2)", kind: "client" as const }];
  it("is the pick's own, the same each time it's picked, and never too long to send", () => {
    expect(pickLabel([], "a", " Hale\n v.  Ortiz ")).toBe("Hale v. Ortiz");
    expect(pickLabel(picks, "c", "Hale")).toBe("Hale (3)");
    expect(pickLabel(picks, "b", "Hale & Sons, renamed")).toBe("Hale (2)");
    expect(pickLabel([{ id: "x", label: "👍".repeat(190) }], "c", "👍".repeat(300))).toBe(`${"👍".repeat(190)} (2)`);
  });
});

describe("composeMessage", () => {
  it("shows the name a person has now, and the last one picked of two by the same name", () => {
    const { body, bodyText: text } = composeMessage({ text: "ask @Sam Reyes today", mentions: [{ ...SAM, name: "Samira Reyes" }] });
    expect(text).toBe("ask @Samira Reyes today");
    expect(toMarkup(body)).toEqual({ text: "ask @Samira Reyes today", mentions: [{ id: SAM.id, label: "Samira Reyes" }] });
    const other = { id: "00000000-0000-4000-8000-000000000009", label: "Sam Reyes" };
    expect(toMarkup(composeMessage({ text: "@Sam Reyes", mentions: [SAM, other] }).body).mentions).toEqual([other]);
  });

  it("makes the body and its plain text from what was typed", () => {
    expect(composeMessage({ text: "*Filed* today, see `Ex. A`\n- @Sam Reyes", mentions: [SAM] })).toEqual({
      body: p("*Filed* today, see `Ex. A`\n- @Sam Reyes"),
      bodyText: "Filed today, see Ex. A\n• @Sam Reyes",
    });
  });
});

describe("wideMention", () => {
  it("finds @here and @channel wherever they are read as mentions, and nowhere else", () => {
    expect(wideMention(p("*@channel* please read"))).toBe("channel");
    expect(wideMention(p("> @here\n- and @channel"))).toBe("channel");
    expect(wideMention(p("1. (@here)"))).toBe("here");
    for (const s of ["`@channel`", "me@channel.example", "@channels", "https://x.co/@here", "@Sam Reyes"]) expect(wideMention(p(s))).toBeNull();
  });
});

describe("isValidBody", () => {
  it("refuses unknown marks, repeated marks, marks with attributes and unknown blocks", () => {
    const text = (marks: unknown) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks }] }] });
    expect(isValidBody(text([{ type: "bold" }]))).toBe(true);
    expect(isValidBody(text([{ type: "link", attrs: { href: "javascript:alert(1)" } }]))).toBe(false);
    expect(isValidBody(text([{ type: "bold" }, { type: "bold" }]))).toBe(false);
    expect(isValidBody(text([{ type: "bold", attrs: {} }]))).toBe(false);
    expect(isValidBody(text([]))).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "heading", content: [] }] })).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "blockquote", content: [] }] })).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "bulletList", content: [{ type: "listItem", content: [] }] }] })).toBe(false);
    expect(isValidBody({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "x", marks: [{ type: "bold" }] }] }] })).toBe(false);
  });

  it("refuses anything it doesn't name, wherever it is", () => {
    const hidden = { x: { type: "mention", attrs: { id: "channel" } } };
    const mention = (extra: object) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: "here", label: "here" }, ...extra }] }] });
    expect(isValidBody(mention({ marks: [{ type: "bold" }] }))).toBe(true);
    expect(isValidBody(mention({ marks: [{ type: "code" }] }))).toBe(false);
    expect(isValidBody(mention({ text: "x" }))).toBe(false);
    const para = { type: "paragraph", content: [{ type: "text", text: "x" }] };
    for (const body of [
      { type: "doc", content: [para], attrs: hidden },
      { type: "doc", content: [{ ...para, attrs: hidden }] },
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", attrs: hidden }] }] },
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "hardBreak", attrs: hidden }] }] },
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: "here", label: "here", ...hidden } }] }] },
      { type: "doc", content: [{ type: "blockquote", content: [para], attrs: hidden }] },
      { type: "doc", content: [{ type: "bulletList", content: [{ type: "listItem", content: [para], attrs: hidden }] }] },
      { type: "doc", content: [{ type: "orderedList", attrs: { start: 2, ...hidden }, content: [{ type: "listItem", content: [para] }] }] },
      { type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "x", attrs: hidden }] }] },
      { type: "doc", content: [{ type: "codeBlock", attrs: hidden }] },
    ])
      expect(isValidBody(body), JSON.stringify(body)).toBe(false);
  });
});

describe("toolbar edits", () => {
  it("wraps and unwraps a selection", () => {
    expect(wrapSelection("say hi now", 4, 6, "bold")).toEqual({ text: "say *hi* now", start: 5, end: 7 });
    expect(wrapSelection("say *hi* now", 5, 7, "bold")).toEqual({ text: "say hi now", start: 4, end: 6 });
  });
  it("prefixes and unprefixes lines", () => {
    expect(prefixLines("a\nb", 0, 3, "bullet").text).toBe("- a\n- b");
    expect(prefixLines("- a\n- b", 0, 7, "bullet").text).toBe("a\nb");
    expect(prefixLines("a\nb", 0, 3, "number").text).toBe("1. a\n2. b");
    expect(prefixLines("x", 0, 1, "codeBlock").text).toBe("```\nx\n```");
  });
});

describe("noCall", () => {
  const calls = (text: string) => wideMention(composeMessage({ text, mentions: [] }).body) !== null;

  it("makes a word of every @channel and @here that would call", () => {
    const wide = ["@channel", "hi @here.", "*@channel*", "(@here)", "> @channel", "- @here", "1. @channel", "[x](https://a.example).@channel", "https://a.example/x @here", "_so @channel_ and @here", "a\n@channel"];
    for (const text of wide) expect([text, calls(text), calls(noCall(text))]).toEqual([text, true, false]);
  });

  it("changes nothing else: an address, a mail address, words that lead somewhere, another name", () => {
    for (const text of ["https://a.example/@channel/live", "https://a.example/?to=@here", "ops@channel.example", "[our @channel page](https://a.example/@here)", "@channels and @Dana", "me@here"]) expect(noCall(text)).toBe(text);
  });
});
