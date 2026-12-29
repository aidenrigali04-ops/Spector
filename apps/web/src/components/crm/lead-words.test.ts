import { describe, expect, it } from "vitest";
import { joinedText, leadText, noneLedText, type LeftOut } from "./lead-words";

const out = (count: number, ...names: string[]): LeftOut => ({ ids: Array.from({ length: count }, (_, i) => `m${i}`), names });
const said = (changed: number, joined: number, refused: LeftOut = out(0), unchanged = 0) =>
  leadText(`Assigned ${changed + unchanged} ${changed + unchanged === 1 ? "matter" : "matters"} to Alex Kim`, "Alex Kim", { changed, unchanged, joined, refused });

describe("what choosing a lead says", () => {
  it("says nothing more when no team changed", () => {
    expect(said(4, 0)).toBe("Assigned 4 matters to Alex Kim");
  });

  it("says whose teams they joined, in a sentence that fits whatever was said before it", () => {
    expect(joinedText("Alex Kim")).toBe("Alex Kim joined the matter's team as a lead");
    expect(said(1, 1)).toBe("Assigned 1 matter to Alex Kim. Alex Kim joined its team");
    expect(said(4, 4)).toBe("Assigned 4 matters to Alex Kim. Alex Kim joined their teams");
    expect(said(1200, 1100)).toBe("Assigned 1200 matters to Alex Kim. Alex Kim joined the team on 1,100 of them");
    // One was theirs already.
    expect(said(1, 1, out(0), 1)).toBe("Assigned 2 matters to Alex Kim. Alex Kim joined the team on 1 of them");
  });

  it("names the matters left out", () => {
    expect(said(2, 0, out(1, "Harbor lease"))).toBe("Assigned 2 matters to Alex Kim. Harbor lease stayed as it was: Alex Kim has to be on its team first");
    expect(said(2, 1, out(2, "Harbor lease", "Quiet sale"))).toBe(
      "Assigned 2 matters to Alex Kim. Alex Kim joined the team on 1 of them. Harbor lease and Quiet sale stayed as they were: Alex Kim has to be on the team first",
    );
    expect(said(2, 0, out(3, "Harbor lease", "Quiet sale"))).toContain("Harbor lease, Quiet sale and 1 other stayed");
    expect(said(2, 0, out(1202, "Harbor lease", "Quiet sale"))).toContain("Harbor lease, Quiet sale and 1,200 others stayed");
  });

  it("says why when none of them could be", () => {
    expect(noneLedText("Alex Kim", out(1, "Harbor lease"))).toBe("Harbor lease wasn't assigned: Alex Kim has to be on its team first");
    expect(noneLedText("Alex Kim", out(5, "Harbor lease", "Quiet sale"))).toBe("Harbor lease, Quiet sale and 3 others weren't assigned: Alex Kim has to be on the team first");
  });
});
