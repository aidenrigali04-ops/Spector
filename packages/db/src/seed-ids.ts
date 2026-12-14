/**
 * The fictional firm every local database starts with. Invented names; emails on example.com.
 * Fixed ids, so tests and the "Sign in as" screen can name them.
 */
export const SEED = {
  firmId: "5eed0000-0000-4000-8000-00000000f177",
  firmName: "Marrow & Lisle LLP",
  /** A mid-sized New York and New Jersey firm; new matters stay with their team. */
  profile: {
    size: "11_50",
    states: ["NJ", "NY"],
    practiceAreas: ["business", "employment", "estate_planning", "litigation"],
    feeModels: ["hourly", "flat", "contingency"],
  },
  people: {
    dana: "5eed0000-0000-4000-8000-00000000da7a",
    sam: "5eed0000-0000-4000-8000-000000005a77",
    priya: "5eed0000-0000-4000-8000-0000000097a1",
  },
  clients: {
    bellhaven: "5eed0000-0000-4000-8000-0000000c11e1",
    ridgeway: "5eed0000-0000-4000-8000-0000000c11e2",
  },
  matters: {
    contractDispute: "5eed0000-0000-4000-8000-00000000a771",
    leaseRenewal: "5eed0000-0000-4000-8000-00000000a772",
    ridgewayAcquisition: "5eed0000-0000-4000-8000-00000000a773",
  },
} as const;
