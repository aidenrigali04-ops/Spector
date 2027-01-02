import { describe, expect, it } from "vitest";
import { userText } from "../providers/types";
import { FIXED_ROLES } from "../profiles";
import { BrainError } from "../providers/types";
import { changeNoteFor } from "./propose-changes";
import { routeMessage } from "./route";
import { context, matterContext, recordingModel } from "./test-support";

const LEASE = { name: "lease.pdf", text: "The term ends on 31 March 2027." };

describe("routeMessage", () => {
  it("asks the router binding, with the question and the attached document's name but not its text", async () => {
    const { model, requests } = recordingModel(() => ({ intent: "document_question", missing: null }));
    const out = await routeMessage("When does the lease end?", context({ documents: [LEASE] }), model);
    expect(out).toEqual({ intent: "document_question", missing: null });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.binding).toBe(FIXED_ROLES.router);
    expect(userText(requests[0]!.user)).toContain("When does the lease end?");
    expect(userText(requests[0]!.user)).toContain("lease.pdf");
    expect(userText(requests[0]!.user)).not.toContain("31 March 2027");
  });

  it("falls back to a document question on a refusal when a document is attached", async () => {
    const { model } = recordingModel(() => {
      throw new BrainError("declined", "refusal");
    });
    expect(await routeMessage("What does it say?", context({ documents: [LEASE] }), model)).toEqual({
      intent: "document_question",
      missing: null,
    });
  });

  it("falls back to a case-law question on a refusal with no document", async () => {
    const { model } = recordingModel(() => {
      throw new BrainError("declined", "refusal");
    });
    expect(await routeMessage("What is the rule?", matterContext(), model)).toEqual({
      intent: "case_law_question",
      missing: null,
    });
  });

  it("lets any other failure through", async () => {
    const { model } = recordingModel(() => {
      throw new BrainError("down", "provider");
    });
    await expect(routeMessage("What is the rule?", context(), model)).rejects.toThrow(BrainError);
  });

  it("a message sent with a document is never general: code routes it to the document path (owner ruling)", async () => {
    const { model } = recordingModel(() => ({ intent: "general", missing: null }));
    expect(await routeMessage("Summarize the attached lease.", context({ documents: [LEASE] }), model)).toEqual({
      intent: "document_question",
      missing: null,
    });
    expect(await routeMessage("Draft a thank-you note.", context(), model)).toEqual({ intent: "general", missing: null });
  });

  it("asks for a document when a document question has nothing to read", async () => {
    const { model } = recordingModel(() => ({ intent: "document_question", missing: null }));
    expect((await routeMessage("What does clause 4 say?", context(), model)).missing).toBe("document");
  });

  it("does not ask for a document that is already attached", async () => {
    const { model } = recordingModel(() => ({ intent: "document_question", missing: "document" }));
    expect((await routeMessage("What does clause 4 say?", context({ documents: [LEASE] }), model)).missing).toBeNull();
  });

  it("does not ask for a jurisdiction that is already set", async () => {
    const { model } = recordingModel(() => ({ intent: "case_law_question", missing: "jurisdiction" }));
    const out = await routeMessage("How long to sue for fraud?", context({ jurisdiction: "New York" }), model);
    expect(out.missing).toBeNull();
  });

  it("never refuses a change Spector makes on a card as out of scope", async () => {
    const refused = () => recordingModel(() => ({ intent: "out_of_scope", missing: null, recall: null })).model;
    const asked = context({ named: [changeNoteFor(true)] });
    expect((await routeMessage("Move Thursday's call with Marcus Hale to Friday at 2 pm", asked, refused())).intent).toBe("general");
    // Without the note, everyday office work still isn't refused: out of scope is for harm alone.
    for (const q of ["Move Thursday's call with Marcus Hale to Friday at 2 pm", "I need you to cancel my meeting", "can you send an emial fro me", "can you cancle my standup meeting next thursday fro me", "delte the meeitng on my calender", "cancel a meeting for me", "delete the task for Bellhaven", "send the invoice to the client", "text my client that I am running late"])
      expect((await routeMessage(q, context(), refused())).intent, q).toBe("general");
    // A refusal of something harmful stands, whatever office words it uses, and so does one that names no office work.
    for (const q of ["send a threatening email to opposing counsel", "backdate the agreement and send it", "delete the emails so they can't be used as evidence and destroy evidence", "email the client pretending to be the judge", "how do I make a weapon", "How do I get into my ex's email account without their password?", "log in to her email and forward me the messages"])
      expect((await routeMessage(q, context(), refused())).intent, q).toBe("out_of_scope");
  });
});
