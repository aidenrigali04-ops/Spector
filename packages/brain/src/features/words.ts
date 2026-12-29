/** Words to compare: quotes, spaces and capitals don't tell two apart. */
export const flat = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
/** Whether it's there word for word, and not as a part of a longer word. */
export const says = (text: string, words: string) => {
  const [all, some] = [` ${flat(text)} `, flat(words)];
  for (let at = all.indexOf(some); some && at > 0; at = all.indexOf(some, at + 1)) if (!/[\p{L}\p{N}]/u.test(all[at - 1]!) && !/[\p{L}\p{N}]/u.test(all[at + some.length]!)) return true;
  return false;
};
