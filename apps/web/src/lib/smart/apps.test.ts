import { describe, expect, it } from "vitest";
import { appsIn, type AppReading } from "./apps";

const read = (over: Partial<AppReading> = {}): AppReading => ({ message: true, connected: [], caret: -1, settled: true, dismissed: new Set(), ...over });
const found = (text: string, over?: Partial<AppReading>) => appsIn(text, read(over)).map((f) => [text.slice(f.from, f.to), f.id]);

describe("apps in a sentence", () => {
  it("knows a tool by its name, and email by the one that's connected", () => {
    expect(found("Send a @Gmail to him")).toEqual([["@Gmail", "gmail"]]);
    expect(found("put it in google drive")).toEqual([["google drive", "drive"]]);
    expect(found("Send an email to him")).toEqual([["email", null]]);
    expect(found("Send an email to him", { connected: ["zoom", "outlook"] })).toEqual([["email", "outlook"]]);
    expect(found("post it on zoom")).toEqual([["zoom", "zoom"]]);
    // Not on the Integrations screen, so nothing to open.
    expect(found("post it on Slack, then DocuSign")).toEqual([]);
    expect(found("Send it on Zoom")).toEqual([["Zoom", "zoom"]]);
  });

  it("leaves the words those names also are", () => {
    for (const text of ["Zoom in on the clause", "a stripe of land", "the outlook is good", "Drive the point home", "sued Stripe, Inc. for fraud", "drove to drive", "sam@gmail.com"]) {
      expect([text, found(text)]).toEqual([text, []]);
    }
    expect(found("Was the email privileged?", { message: false })).toEqual([]);
    expect(found("email him the email from Tuesday")).toEqual([["email", null]]);
  });

  it("waits for the word, and stays away once told to", () => {
    expect(found("use gmail", { caret: 9, settled: false })).toEqual([]);
    expect(found("use gmail ", { caret: 10, settled: false })).toEqual([["gmail", "gmail"]]);
    expect(found("use gmail", { dismissed: new Set(["gmail"]) })).toEqual([]);
  });
});
