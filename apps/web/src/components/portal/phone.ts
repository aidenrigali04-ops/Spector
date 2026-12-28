/** What a phone dials: the first number of "(212) 555-0142 x12" or "555-0142 / 555-0143". */
export const dialled = (phone: string): string => phone.split(/[x/]/)[0]!.replace(/[^\d+]/g, "");
