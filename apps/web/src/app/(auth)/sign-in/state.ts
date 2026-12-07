/**
 * Where someone is in signing in. The server decides each next step; the page only draws it.
 * `n` counts the server's answers, so the page can start a step afresh after each one.
 */
export type SignInState = { n?: number } & (
  | { step: "email"; email?: string; error?: string }
  | { step: "code"; email: string; error?: string; resent?: boolean }
  /** Signed in with the email code, and no authenticator app yet: explain, then set one up. */
  | { step: "setup"; error?: string }
  | { step: "enroll"; factorId: string; qr: string; secret: string; error?: string }
  | { step: "totp"; factorId: string; error?: string }
  /** Signed in: the page loads `next`, a path inside the app, afresh. */
  | { step: "done"; next: string }
);
