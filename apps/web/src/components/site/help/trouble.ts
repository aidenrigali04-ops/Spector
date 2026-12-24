/** What goes wrong most, and what to do about it. The help center lists these under "When it isn’t working". */
export const TROUBLE: { q: string; a: string }[] = [
  {
    q: "I can’t sign in",
    a: "Signing in takes your email, your password and a code we email you. If the code doesn’t come, look in spam, and check the address: it’s the one you signed up or were invited with. To choose a new password, press Set or reset password on the sign-in page.",
  },
  {
    q: "A matter won’t open",
    a: "It needs two things first: its conflict search cleared, and the engagement marked as signed. The matter’s page says which one is missing, with a button that takes you there.",
  },
  {
    q: "My client can’t open the signing link",
    a: "A link stops working when the agreement expires, is voided or goes back to draft. Open the agreement, copy the newest link for that person and send it to them. If you set an access code, they need that too.",
  },
  {
    q: "My client says the invoice never came",
    a: "Open the invoice. Its Timeline says when it went and to which address. Send it again, or press Copy payment link and put it in an email of your own.",
  },
  {
    q: "A colleague can’t see a matter",
    a: "It’s open to its team only, or walled off. Add them under Team, on the matter’s Matter file page. If you can’t see it either, ask the lawyer who runs it.",
  },
  {
    q: "A correct citation says Mismatch",
    a: "Often it’s the case name, shortened one way in the brief and another way in the record. Press the result to see both, then decide.",
  },
  {
    q: "Something is missing from my Word file",
    a: "Pictures, equations, comments and tracked changes stay behind when you upload it. Accept the tracked changes you want in Word, then upload it again.",
  },
  {
    q: "My changes aren’t in the file I downloaded",
    a: "They’re probably suggestions nobody has accepted. A Word or PDF copy leaves those out. Accept them, then download it again.",
  },
];
