import { describe, expect, it } from "vitest";
import { spelledOut } from "./command-spelling";

describe("a command read through a slip of the fingers", () => {
  it("mends a swapped, dropped or extra letter in a command word", () => {
    expect(spelledOut("can you cancle my standup meeting next thursday fro me")).toBe("can you cancel my standup meeting next thursday fro me");
    expect(spelledOut("delte the meeitng on my calender tommorow")).toBe("delete the meeting on my calendar tomorrow");
    expect(spelledOut("reschedual my apointment and shedule a metting")).toBe("reschedule my appointment and schedule a meeting");
    expect(spelledOut("send an emial, pls remvoe the dealine")).toBe("send an email, please remove the deadline");
    expect(spelledOut("cancell the hearng")).toBe("cancel the hearing");
  });

  it("leaves real words, names and what is spelled right as typed", () => {
    for (const said of [
      "Cancel my meeting with Clint Mater on Thursday",
      "What does the latter clause charge the client?",
      "Change the stages of the matters and update the invoices",
      "There is a chance the crate arrives; massage the schedule",
      "Rename the Mutual NDA agreement to Mutual NDA 2027",
      "Move the hearing for Bellhaven to Friday at 2 pm",
    ])
      expect(spelledOut(said)).toBe(said);
  });
});
