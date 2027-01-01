import type { ActivityRow } from "@spector/db";
import { describe, expect, it } from "vitest";
import { activityLine, activityTime } from "./activity-copy";

const row = (action: ActivityRow["action"], detail: Record<string, unknown> = {}, subjectName: string | null = null): ActivityRow => ({
  id: "1",
  action,
  at: "2026-12-06T14:14:00.000Z",
  actorName: "Dana Okafor",
  subjectName,
  detail,
});

describe("activityLine", () => {
  it("says what happened, in plain words, for each action", () => {
    expect(activityLine(row("matter_created", { access: "team" }))).toBe("Dana Okafor created this matter (Team only)");
    expect(activityLine(row("matter_access_changed", { from: "team", to: "walled" }))).toBe("Dana Okafor changed access from Team only to Walled");
    expect(activityLine(row("matter_access_changed", { from: "walled", to: "open" }))).toBe("Dana Okafor changed access from Walled to Open to firm");
    expect(activityLine(row("matter_team_added", { role: "member" }, "Sam Reyes"))).toBe("Dana Okafor added Sam Reyes to the team");
    expect(activityLine(row("matter_team_removed", { role: "member" }, "Sam Reyes"))).toBe("Dana Okafor removed Sam Reyes from the team");
    expect(activityLine(row("matter_team_removed", { role: "member", joined_again: true }, "Sam Reyes"))).toBe(
      "Sam Reyes joined the firm again, and isn't on this matter's team until someone adds them",
    );
    expect(activityLine(row("check_filed", { document_name: "Opposition brief.pdf" }))).toBe("Dana Okafor filed the check “Opposition brief.pdf”");
  });

  it("covers the rest of a matter's trail", () => {
    expect(activityLine(row("matter_team_role_changed", { from: "member", to: "lead" }, "Sam Reyes"))).toBe("Dana Okafor made Sam Reyes a lead");
    expect(activityLine(row("matter_team_role_changed", { from: "lead", to: "member" }, "Sam Reyes"))).toBe("Dana Okafor made Sam Reyes a team member");
    expect(activityLine(row("check_unfiled", { document_name: "Brief.pdf" }))).toBe("Dana Okafor took the check “Brief.pdf” off this matter");
  });

  it("says what happened to the fact sheet", () => {
    expect(activityLine(row("matter_fact_added", { label: "Lease ends" }))).toBe("Dana Okafor added “Lease ends” to the fact sheet");
    expect(activityLine(row("matter_fact_changed", { label: "Lease ends" }))).toBe("Dana Okafor changed “Lease ends” on the fact sheet");
    expect(activityLine(row("matter_fact_removed", { label: "Lease ends" }))).toBe("Dana Okafor removed “Lease ends” from the fact sheet");
    expect(activityLine(row("matter_fact_removed", {}))).toBe("Dana Okafor removed a fact from the fact sheet");
    expect(activityLine(row("fact.classified", { label: "Lease ends", classification: "client_reported" }))).toBe("Dana Okafor marked “Lease ends” Client-reported on the fact sheet");
    expect(activityLine(row("fact.classified", { label: "Lease ends", classification: "bogus" }))).toBe("Dana Okafor changed the basis of “Lease ends” on the fact sheet");
    expect(activityLine(row("fact.retired", { label: "Lease ends" }))).toBe("Dana Okafor retired “Lease ends” from the fact sheet");
    expect(activityLine(row("fact.restored", {}))).toBe("Dana Okafor restored a fact to the fact sheet");
    expect(activityLine(row("fact.sourced", { label: "Lease ends" }))).toBe("Dana Okafor linked a source to “Lease ends” on the fact sheet");
    expect(activityLine(row("fact.unsourced", {}))).toBe("Dana Okafor took the source off a fact on the fact sheet");
  });

  it("says who put it on legal hold, released it and exported its messages", () => {
    expect(activityLine(row("matter.hold_placed", { reason: "Litigation expected" }))).toBe("Dana Okafor put this matter on legal hold");
    expect(activityLine(row("matter.hold_released"))).toBe("Dana Okafor released this matter's legal hold");
    expect(activityLine(row("messages.exported", { messages: 12, files: 1 }))).toBe("Dana Okafor exported this matter's messages");
    expect(activityLine(row("message.deleted"))).toBe("Dana Okafor deleted a message in this matter's channel");
  });

  it("never shows a name the reader can't see, nor a raw value", () => {
    expect(activityLine({ ...row("matter_team_added", {}, null), actorName: "" })).toBe("Someone added someone to the team");
    expect(activityLine(row("matter_created", { access: "bogus" }))).toBe("Dana Okafor created this matter");
    expect(activityLine(row("check_filed", {}))).toBe("Dana Okafor filed a check");
  });
});

describe("activityTime", () => {
  it("reads like Dec 6, 2026, 2:14 PM", () => {
    expect(activityTime("2026-12-06T14:14:00.000Z", "UTC")).toBe("Dec 6, 2026, 2:14 PM");
  });
});
