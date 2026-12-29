import { describe, expect, it } from "vitest";
import { ChangeProposal } from "../answer";
import { asksToHandOn, clockSaid, dayWorked, minutesSaid, sameWork, timeOn, withoutClock, workDay } from "./hand-on";

describe("what asks for work to be handed on", () => {
  it.each([
    "Make a task for Sam to send the exhibits by Friday",
    "make tasks from what this document leaves us to do",
    "Can you add a to-do to call the landlord?",
    "Remind me to check the notice period on Monday",
    "Assign the disclosure schedules to Priya",
    "Add the closing date to the calendar",
    "Put the dates in section 4 in the calendar",
    "Schedule a call with the client on Thursday at 2 pm",
    "Create an event for the hearing",
    "Log 1.2 hours for drafting this",
    "log my time on this",
    "Record 45 minutes for reviewing the lease",
    "Add a time entry for this",
    "Add 0.5 hours for drafting the letter",
    "Tell the team this is ready to review",
    "Let Sam know the indemnity is still open",
    "Post a note to the matter’s channel that this is final",
    "Start an engagement letter for this client",
    "Create an agreement from this",
    "Send this for signature",
    "Please, would you make a task of this?",
    "I need a task for Sam to send the exhibits",
    "Set up a meeting with Sam on Friday",
    "Set up a call",
    "Create a deadline for June 5",
    "Add a hearing on June 5",
  ])("%s", (said) => expect(asksToHandOn(said)).toBe(true));

  it.each([
    "What tasks does this leave us?",
    "When is the closing date?",
    "Add a paragraph on insurance after section 5",
    "Add a clause that time is of the essence",
    "Add a task to the list in section 4",
    "Add events of default",
    "Create an Events of Default section",
    "Add 30 days to the calendar period",
    "Add a deadline for the tenant's notice",
    "I need a paragraph on insurance",
    "Tell me how it ends",
    "Tell us who has to give notice",
    "Let the tenant end the lease early",
    "Write a cover letter to the landlord",
    "Draft an indemnity",
    "Make the notice period 45 days",
    "Shorten the agreement",
    "How many hours may they work?",
    "Set the deposit at $7,500",
    "",
  ])("not: %s", (said) => expect(asksToHandOn(said)).toBe(false));
});

describe("the time of day", () => {
  it.each([
    ["at 2 pm", "14:00", "15:00"],
    ["Thursday at 2:30 p.m.", "14:30", "15:30"],
    ["from 9 to 10:30 am", "09:00", "10:30"],
    ["11 to 1 pm", "11:00", "13:00"],
    ["2-3:30pm", "14:00", "15:30"],
    ["at noon", "12:00", "13:00"],
    ["at 12 am", "00:00", "01:00"],
    ["at 15:45", "15:45", "16:45"],
    ["at 11:30 pm", "23:30", "23:59"],
    // Without AM or PM, the one in office hours.
    ["Thursday at 2:30", "14:30", "15:30"],
    ["on Friday at 3", "15:00", "16:00"],
    ["from 2 to 3:30", "14:00", "15:30"],
    ["from 9 to 5 on Friday", "09:00", "17:00"],
    ["11:30-12:30", "11:30", "12:30"],
    ["at 02:30", "02:30", "03:30"],
    ["between 2 and 3 pm", "14:00", "15:00"],
    ["2 pm to 3", "14:00", "15:00"],
    ["from 10 am on Friday until 2 pm", "10:00", "14:00"],
  ])("%s", (said, from, to) => expect(clockSaid(said)).toEqual({ from, to }));
  it.each(["on Friday", "by June 5, 2027", "at 14 pm", "10 am, 2 pm and 4 pm", "from 5 pm to 3 pm", "in 2 weeks", "10 am or 2 pm", "from 2 to 3 weeks", "at 7 days' notice", "from June 5 to 7, 2027", "January 7 and 8", "2027-03-05"])("none in: %s", (said) => expect(clockSaid(said)).toBeNull());
});

it.each([
  ["on Thursday from 2 to 3 pm", "on Thursday"],
  ["Thursday, January 7, 2027 at 9:30 a.m.", "Thursday, January 7, 2027"],
  ["by noon on Friday", "on Friday"],
  ["tomorrow 2-3:30pm", "tomorrow"],
  ["no later than March 3, 2027", "no later than March 3, 2027"],
  ["on Friday at 3", "on Friday"],
  ["between 2 and 3 pm on Thursday", "on Thursday"],
  ["March 3 at 5 pm Eastern", "March 3"],
  ["5:00 p.m. (Eastern Time) on March 3, 2027", "on March 3, 2027"],
])("the day of: %s", (said, day) => expect(withoutClock(said)).toBe(day));

describe("time worked", () => {
  it.each([
    ["Log 1.2 hours for drafting this", 72],
    ["an hour and a half", 90],
    ["half an hour", 30],
    ["1h 30m", 90],
    ["1h30m on this", 90],
    ["45 minutes", 45],
    ["two hours", 120],
    ["1 hour and 15 minutes", 75],
    [".3 hrs", 18],
    ["a 20-minute call", 20],
    ["1/2 hour", 30],
    ["1 1/2 hours", 90],
    ["1½ hours", 90],
    ["3/4 of an hour", 45],
    ["1:15 hours", 75],
    ["1h15", 75],
    ["a quarter of an hour", 15],
    ["three quarters of an hour", 45],
    ["half hour", 30],
    ["two hours and a quarter", 135],
    ["twenty-five minutes", 25],
    ["about 2 hours on the lease", 120],
  ])("%s", (said, minutes) => expect(minutesSaid(said)).toBe(minutes));
  it.each(["log my time on this", "at 9 am", "30 hours", "two hours on the lease and 1 hour on the letter", "the $4M deal", "0 hours", "2-3 hours", "2 to 3 hours", "two or three hours", "an hour or two", "1 hour 15", "thirty-five minutes", "a few hours", "9 a m"])("none in: %s", (said) => expect(minutesSaid(said)).toBeNull());
});

it("knows one thing to do by two names", () => {
  expect(sameWork("Send the exhibits to the landlord", "Send exhibits")).toBe(true);
  expect(sameWork("Send the exhibits", "Call the landlord")).toBe(false);
  expect(sameWork("", "Call the landlord")).toBe(false);
});

it("a card holds only what can be made", () => {
  const on = { clientId: crypto.randomUUID(), matterId: null, name: "Tidewell Marine" };
  const task = { kind: "add_task", title: "Send the exhibits", on, assignee: { id: crypto.randomUUID(), name: "Dana Whitlock" }, day: "2027-01-08", time: null, remind: false, notes: "" };
  expect(ChangeProposal.safeParse(task).success).toBe(true);
  expect(ChangeProposal.safeParse({ ...task, title: "  " }).success).toBe(false);
  expect(ChangeProposal.safeParse({ ...task, day: "Friday" }).success).toBe(false);
  expect(ChangeProposal.safeParse({ kind: "log_time", title: "", on, day: "2027-01-08", minutes: 2000 }).success).toBe(false);
});

describe("the day that words for when come to", () => {
  // A Tuesday, still Monday evening in Los Angeles.
  const now = new Date("2027-03-16T03:00:00Z");
  const day = (words: string, inText: string | null = null, zone = "America/New_York") => workDay({ words, inText }, now, zone);

  it("counts the person's own words from now, on the firm's clock, and reads the time of day off them", () => {
    expect(day("tomorrow")).toBe("2027-03-16");
    expect(day("yesterday")).toBe("2027-03-14");
    expect(day("on Friday from 2 to 3 pm")).toBe("2027-03-19");
    expect(day("by April 2, 2027")).toBe("2027-04-02");
    expect(day("tomorrow", null, "Asia/Tokyo")).toBe("2027-03-17");
    expect(day("on Friday at 3")).toBe("2027-03-19");
    expect(day("April 2 at 5 pm Eastern")).toBe("2027-04-02");
  });

  it("takes a document's day only where it's written, and never counts one", () => {
    const text = "Buyer shall object no later than April 9, 2027, and Seller shall answer within ten days after that.";
    expect(day("no later than April 9, 2027", text)).toBe("2027-04-09");
    expect(day("no later than April 9, 2027 at 5:00 p.m. Eastern Time", "Buyer shall object no later than April 9, 2027 at 5:00 p.m. Eastern Time.")).toBe("2027-04-09");
    expect(day("within ten days after that", text)).toBeNull();
    expect(day("tomorrow", "Seller shall deliver the books tomorrow.")).toBeNull();
    expect(workDay(null, now, "America/New_York")).toBeNull();
  });
});

it("work was done on a day that has been", () => {
  // Tuesday, December 29.
  const worked = (words: string) => dayWorked({ words, inText: null }, new Date("2026-12-29T17:00:00Z"), "America/New_York");
  expect(["on Monday", "Tuesday", "last Tuesday", "Friday morning", "yesterday", "two days ago", "a week ago", "December 10"].map(worked)).toEqual([
    "2026-12-28",
    "2026-12-29",
    "2026-12-22",
    "2026-12-25",
    "2026-12-28",
    "2026-12-27",
    "2026-12-22",
    "2026-12-10",
  ]);
  expect(worked("on Friday, January 8, 2027")).toBe("2027-01-08");
  expect(worked("on Monday and Tuesday")).toBeNull();
  expect(dayWorked(null, new Date(), "America/New_York")).toBeNull();
});

describe("a time, on the firm's clock", () => {
  const on = (words: string, day: string | null = "2027-03-03", zone = "America/Los_Angeles") => timeOn(words, day, new Date("2026-12-29T17:00:00Z"), zone);

  it("is as said when it's the firm's own", () => {
    expect(on("at 2 pm")).toEqual({ day: "2027-03-03", time: { from: "14:00", to: "15:00" }, notes: [] });
    expect(on("at 2 pm Pacific")).toEqual({ day: "2027-03-03", time: { from: "14:00", to: "15:00" }, notes: [] });
    expect(on("on March 3, 2027")).toEqual({ day: "2027-03-03", time: null, notes: [] });
  });

  it("is worked out from another zone's, with what it was", () => {
    expect(on("March 3 at 5 pm Eastern")).toEqual({ day: "2027-03-03", time: { from: "14:00", to: "15:00" }, notes: ["5 PM Eastern is 2 PM on the firm's clock."] });
    expect(on("from 2:00 to 3:30 p.m. ET", null)).toMatchObject({ day: null, time: { from: "11:00", to: "12:30" } });
    expect(on("5:00 p.m. (Eastern Time)", "2027-03-03", "Asia/Tokyo")).toMatchObject({ day: "2027-03-04", time: { from: "07:00", to: "08:00" }, notes: ["5 PM Eastern Time is 7 AM on the firm's clock, the next day."] });
    expect(on("at 5 pm London time")).toMatchObject({ time: { from: "17:00" }, notes: ["“London time” may not be the firm's time. Check it."] });
  });

  it("is the last minute of a day where that's what is said", () => {
    expect(on("by 11:59 p.m. on March 3, 2027")).toEqual({ day: "2027-03-03", time: { from: "23:59", to: "23:59" }, notes: [] });
    expect(on("by 11:59 p.m. Eastern")).toMatchObject({ time: { from: "20:59", to: "21:59" } });
  });
});
