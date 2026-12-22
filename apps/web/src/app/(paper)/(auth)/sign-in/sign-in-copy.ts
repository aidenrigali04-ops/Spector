/** The real sign-in forms' words (kept out of actions.ts: a "use server" file exports only async functions). */

/** The shortest and longest password Spector takes (Supabase Auth's minimum is set to match; 72 is bcrypt's limit). */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 72;

export const EMAIL_COPY = "Enter your email address, like name@firm.com.";
export const PASSWORD_MISSING_COPY = "Enter your password.";
export const WRONG_PASSWORD_COPY =
  "That email and password don't match. Check them and try again, or set a new password.";
export const TOO_MANY_COPY = "Too many tries. Wait 15 minutes, then try again.";
export const TOO_MANY_SENDS_COPY = "Too many codes asked for. Wait an hour, then try again.";
export const UNAVAILABLE_COPY =
  "Sign-in isn't working right now. Wait a few minutes, then try again.";
export const CODE_FORMAT_COPY = "Enter the code from the email. It's 6 to 10 digits.";
export const BAD_CODE_COPY =
  "That code is wrong or has expired. Check the latest email, or send a new code.";
export const SIGN_IN_EXPIRED_COPY =
  "That sign-in took too long. Enter your password again for a new code.";
/** After the password step the person has shown they hold the account, so this can say what happened. */
export const SEND_FAILED_COPY =
  "We couldn't email a code just now. If an earlier code arrived, use it. If not, wait a minute and send a new code.";
export const NEW_CODE_COPY = "We sent a new code. Use the one in the latest email.";
/** Setting a password starts from an email alone, so nothing here says whether it has an account. */
export const RESET_NEW_CODE_COPY =
  "If the email has an account, we sent a new code. Use the one in the latest email.";
export const PASSWORD_RULE_COPY = `At least ${PASSWORD_MIN} characters. A short phrase you'll remember works well.`;
export const PASSWORD_SHORT_COPY = `Use at least ${PASSWORD_MIN} characters.`;
export const PASSWORD_LONG_COPY = `Use ${PASSWORD_MAX} characters or fewer.`;
export const WEAK_PASSWORD_COPY =
  "Choose a different password. That one is too easy to guess or has appeared in a data breach. Send a new code, then try again.";
export const LINK_RETIRED_COPY =
  "Sign-in links aren't used any more. Sign in with your email and password, then the code we email you. No password yet? Set one first.";
/** The reset page's wrong-code limits: per email, so the same for an email with or without an account. */
export const CODES_SINCE_SEND_COPY = "Too many wrong codes. Send a new code, then try again.";
export const CODES_TODAY_COPY = "Too many wrong codes for this email today. Try again tomorrow.";
/** Sign-up's name field (S2). */
export const NAME_MISSING_COPY = "Enter your name.";
export const NAME_LONG_COPY = "Keep your name to 120 characters.";
