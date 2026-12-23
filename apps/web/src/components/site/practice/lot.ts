import { closure, type Call } from "./survey";

/** The sample firm's house sale (components/try): Walter Greer's lot at 3 Orchard Lane, line by line. */
export interface Line {
  /** As the deed says it. */
  says: string;
  azimuth: number;
  feet: number;
  /** What stands where the line ends, and what the deed says between the length and it. */
  at: string;
  along: string;
}
const dm = (d: number, m: number) => d + m / 60;
export const LOT: readonly Line[] = [
  { says: "North 14° 20′ East", azimuth: dm(14, 20), feet: 236, along: "along land of Holm", at: "a stone bound" },
  { says: "South 82° 05′ East", azimuth: 180 - dm(82, 5), feet: 128.5, along: "", at: "an oak" },
  { says: "South 70° 40′ East", azimuth: 180 - dm(70, 40), feet: 74.25, along: "", at: "an iron pin on Brook Street" },
  { says: "South 9° 45′ West", azimuth: 180 + dm(9, 45), feet: 213.83, along: "along Brook Street", at: "an iron pin on Orchard Lane" },
  { says: "North 83° 40′ West", azimuth: 360 - dm(83, 40), feet: 220.9, along: "along Orchard Lane", at: "the point of beginning" },
];

export const callsOf = (feet: readonly number[]): Pick<Call, "azimuth" | "feet">[] => LOT.map((l, i) => ({ azimuth: l.azimuth, feet: feet[i]! }));

/** The whole description, with the lengths it's given. */
export const deed = (feet: readonly number[]) =>
  `Beginning at an iron pin on the north side of Orchard Lane, at the corner of land of Holm; ${LOT.map((l, i) => `thence ${l.says}, ${feet[i]!.toFixed(2)} feet${l.along ? ` ${l.along}` : ""}, to ${l.at}`).join("; ")}.`;

/** An old farm in rods and half degrees. One line was copied East for West: with it right, the walk closes on 11 acres. */
export const FARM =
  "Beginning at a white oak on the north side of the county road, at the corner of land of Josiah Fenn; thence North 14½ degrees East, 47 rods to a heap of stones; thence South 83 degrees East, 18 rods to a stone wall; thence South 60 degrees East, 18 rods along the wall to a brook; thence South 4½ degrees West, 33 rods by the brook; thence South 56 degrees East, 15 rods, still by the brook, to the county road; thence North 77 degrees West, 31 rods along the road to the place of beginning, being eleven acres, more or less.";

export const AS_DEEDED = LOT.map((l) => l.feet);
export const ACRES = closure(callsOf(AS_DEEDED)).acres;
