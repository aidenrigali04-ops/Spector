import type { ChatEvent } from "@spector/core";
import { userText, type UserBlock } from "../providers/types";
import { describe, expect, it } from "vitest";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { converse, type TurnInput } from "./converse";
import { FixtureChatModel } from "./fixture";
import { proposeFacts } from "./propose-facts";
import { context, recordingModel } from "./test-support";

const LEASE = "THIS LEASE is made on 1 April 2024 between Harbor Lofts LLC and Bellhaven Marine Supply Inc.\nThe term of this lease ends on 31 March 2027.";
const DOCS = [{ name: "Lease.pdf", text: LEASE }];
const MATTER = "5eed0000-0000-4000-8000-00000000c0de";

describe("proposeFacts", () => {
  it("asks the fixed extractor and keeps a proposal only when its quote is in a document", async () => {
    const { model, requests } = recordingModel(() => ({
      facts: [
        { kind: "key_date", label: "Lease ends", value: "31 March 2027", quote: "The term of this lease ends on 31 March 2027." },
        { kind: "party", label: "Landlord", value: "Harbor Lofts LLC", quote: "between Harbor   Lofts LLC" },
        { kind: "court", label: "Court", value: "S.D.N.Y.", quote: "filed in the Southern District of New York" },
      ],
    }));
    const proposals = await proposeFacts("When does the lease end?", DOCS, model);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.binding).toBe(FIXED_ROLES.extractor);
    expect(userText(requests[0]!.user)).toContain(LEASE.split("\n")[1]);
    expect(proposals.map((p) => p.label)).toEqual(["Lease ends", "Landlord"]);
  });

  it("sends the documents first with a cache mark after them, then the question", async () => {
    const { model, requests } = recordingModel(() => ({ facts: [] }));
    await proposeFacts("When does the lease end?", DOCS, model);
    const blocks = requests[0]!.user as UserBlock[];
    const cached = blocks.filter((b) => b.cache);
    expect(cached).toHaveLength(1);
    const cut = blocks.indexOf(cached[0]!);
    expect(userText(blocks.slice(0, cut + 1))).toContain("</document>");
    expect(userText(blocks.slice(cut + 1))).toMatch(/^<question>[\s\S]*Propose the facts\.$/);
  });

  it("sends a stored document by its file", async () => {
    const { model, requests } = recordingModel(() => ({ facts: [] }));
    await proposeFacts("When does the lease end?", [{ name: "Lease.pdf", text: LEASE, fileRef: "file_9" }], model);
    expect(requests[0]!.user as UserBlock[]).toContainEqual({ type: "file", ref: "file_9", chars: LEASE.length });
    expect(userText(requests[0]!.user)).not.toContain("31 March 2027");
  });

  it("asks nothing when no document's text is here to check a quote against (a reload)", async () => {
    const { model, requests } = recordingModel(() => ({ facts: [] }));
    expect(await proposeFacts("When does the lease end?", [{ name: "Lease.pdf", text: null, fileRef: "file_9" }], model)).toEqual([]);
    expect(requests).toHaveLength(0);
  });

  it("keeps at most three, and drops empty or overlong labels and values", async () => {
    const q = "THIS LEASE is made on 1 April 2024";
    const { model } = recordingModel(() => ({
      facts: [
        { kind: "other", label: "", value: "x", quote: q },
        { kind: "other", label: "L".repeat(121), value: "x", quote: q },
        { kind: "other", label: "A", value: "1", quote: q },
        { kind: "other", label: "B", value: "2", quote: q },
        { kind: "other", label: "C", value: "3", quote: q },
        { kind: "other", label: "D", value: "4", quote: q },
      ],
    }));
    expect((await proposeFacts("q", DOCS, model)).map((p) => p.label)).toEqual(["A", "B", "C"]);
  });

  it("makes no call without a document, and a refusal proposes nothing", async () => {
    const { model, requests } = recordingModel(() => ({ facts: [] }));
    expect(await proposeFacts("q", [], model)).toEqual([]);
    expect(requests).toHaveLength(0);
    const refusing: StructuredModel = {
      generate() {
        throw new BrainError("declined", "refusal");
      },
    };
    expect(await proposeFacts("q", DOCS, refusing)).toEqual([]);
  });
});

describe("converse proposes facts in a matter chat", () => {
  const turn = (ctx: ConversationContext): TurnInput => ({ text: "When does the lease end?", slash: null, mode: "quick", ctx, messageId: "m-1" });
  async function collect(input: TurnInput, model: StructuredModel = new FixtureChatModel()) {
    const events: ChatEvent[] = [];
    for await (const e of converse(input, { model, check: fixtureCheckDeps() })) events.push(e);
    return events;
  }

  it("yields the recorded proposals after final, stored nowhere", async () => {
    const events = await collect(turn(context({ documents: DOCS, matterId: MATTER })));
    // The recorded next prompts and the facts follow `final`, each as soon as it is ready.
    expect(events.map((e) => e.type).slice(-3).sort()).toEqual(["facts", "final", "suggestions"]);
    expect(events.find((e) => e.type === "facts")).toEqual({
      type: "facts",
      proposals: [{ kind: "key_date", label: "Lease ends", value: "31 March 2027", quote: "The term of this lease ends on 31 March 2027." }],
    });
  });

  it("proposes nothing outside a matter, nor a fact the sheet already has", async () => {
    const outside = await collect(turn(context({ documents: DOCS })));
    expect(outside.map((e) => e.type)).not.toContain("facts");
    const known = await collect(
      turn(context({ documents: DOCS, matterId: MATTER, facts: [{ id: "f1", label: "lease ends", value: "31 March 2027" }] })),
    );
    expect(known.map((e) => e.type)).not.toContain("facts");
  });

  it("an extractor failure after the answer is not an error", async () => {
    const fixture = new FixtureChatModel();
    const model: StructuredModel = {
      generate(req) {
        if (req.binding === FIXED_ROLES.extractor) throw new Error("boom");
        return fixture.generate(req);
      },
    };
    const events = await collect(turn(context({ documents: DOCS, matterId: MATTER })), model);
    expect(events.map((e) => e.type)).not.toContain("error");
    expect(events.at(-1)!.type).toBe("final");
  });
});
