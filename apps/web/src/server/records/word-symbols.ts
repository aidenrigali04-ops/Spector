/*
 * The pictures-as-letters Word files keep in fonts like Wingdings: a ticked box is the letter "þ" set in Wingdings, and
 * means nothing without its font. Each is turned into the character that looks like it. The ones a law office's forms and
 * lists use are here; any other is `null`, and the page says it has one.
 */

const pairs = (text: string): Map<number, string> =>
  new Map(text.trim().split(/\s+/).map((pair) => [parseInt(pair.slice(0, 2), 16), pair.slice(3)] as [number, string]));

const WINGDINGS = pairs(`
  21:✎ 22:✂ 23:✁ 28:☎ 29:✆ 2A:✉ 34:✆ 36:⌛ 3F:✍ 41:✌ 43:☝ 45:☜ 46:☞ 47:☝ 48:☟ 4A:☺ 4C:☹ 4E:☠ 52:☼ 54:❄
  6C:● 6D:❍ 6E:■ 6F:☐ 70:☐ 71:☐ 72:☐ 73:◆ 74:◆ 75:◆ 76:❖ 77:◆ 78:☒ 7B:❀ 7C:✿ 7D:❝ 7E:❞
  80:⓪ 81:① 82:② 83:③ 84:④ 85:⑤ 86:⑥ 87:⑦ 88:⑧ 89:⑨ 8A:⑩ 8B:⓿ 8C:❶ 8D:❷ 8E:❸ 8F:❹ 90:❺ 91:❻ 92:❼ 93:❽ 94:❾ 95:❿
  9E:· 9F:• A0:▪ A1:○ A2:○ A3:○ A4:◉ A5:◎ A7:▪ A8:☐ AA:✦ AB:★ AC:✶ AD:✴ AE:✹
  D5:⌫ D6:⌦ D8:➢ DC:➲ DF:← E0:→ E1:↑ E2:↓ E3:↖ E4:↗ E5:↙ E6:↘ E7:← E8:→ E9:↑ EA:↓
  EF:⇦ F0:⇨ F1:⇧ F2:⇩ F3:⬄ F4:⇳ FB:✗ FC:✓ FD:☒ FE:☑
`);

const WINGDINGS_2 = pairs(`
  2A:☐ 2B:☐ 30:☐ 4F:✗ 50:✓ 51:☒ 52:☑ 53:☒ 54:☒ 55:⊗ 56:⊗ 57:⊘ 58:⊘
  95:· 96:• 97:● 98:● 99:○ 9A:○ 9B:○ 9E:▪ 9F:■ A0:■ A1:☐ A2:☐ A3:☐ A4:☐ AE:◆ AF:◆
`);

const WINGDINGS_3 = pairs(`
  22:↔ 23:↕ 66:← 67:→ 68:↑ 69:↓ 6A:↖ 6B:↗ 6C:↙ 6D:↘ 70:▲ 71:▼ 72:△ 73:▽ 74:◀ 75:▶ 76:◁ 77:▷ 7D:▶ 80:▲ 81:▼ 84:◀ 85:▶
`);

const WEBDINGS = pairs(`
  33:← 34:→ 35:↑ 36:↓ 37:↔ 3D:→ 59:♥ 61:✓ 63:☐ 67:■ 69:ℹ 6E:● 72:✗ 78:✗ 9A:✉ C8:☎
`);

const SYMBOL = pairs(`
  22:∀ 24:∃ 27:∋ 2A:∗ 2D:− 40:≅ 41:Α 42:Β 43:Χ 44:Δ 45:Ε 46:Φ 47:Γ 48:Η 49:Ι 4A:ϑ 4B:Κ 4C:Λ 4D:Μ 4E:Ν 4F:Ο 50:Π 51:Θ
  52:Ρ 53:Σ 54:Τ 55:Υ 56:ς 57:Ω 58:Ξ 59:Ψ 5A:Ζ 5C:∴ 5E:⊥ 60:‾ 61:α 62:β 63:χ 64:δ 65:ε 66:φ 67:γ 68:η 69:ι 6A:ϕ 6B:κ
  6C:λ 6D:μ 6E:ν 6F:ο 70:π 71:θ 72:ρ 73:σ 74:τ 75:υ 76:ϖ 77:ω 78:ξ 79:ψ 7A:ζ 7E:∼ A0:€ A1:ϒ A2:′ A3:≤ A4:⁄ A5:∞ A6:ƒ
  A7:♣ A8:♦ A9:♥ AA:♠ AB:↔ AC:← AD:↑ AE:→ AF:↓ B0:° B1:± B2:″ B3:≥ B4:× B5:∝ B6:∂ B7:• B8:÷ B9:≠ BA:≡ BB:≈ BC:…
  C4:⊗ C5:⊕ C6:∅ C7:∩ C8:∪ C9:⊃ CC:⊂ CE:∈ CF:∉ D0:∠ D2:® D3:© D4:™ D5:∏ D6:√ D7:⋅ D8:¬ D9:∧ DA:∨ DB:⇔ DC:⇐ DD:⇑ DE:⇒
  DF:⇓ E0:◊ E2:® E3:© E4:™ E5:∑ F2:∫
`);

const FONTS = new Map([
  ["wingdings", WINGDINGS],
  ["wingdings 2", WINGDINGS_2],
  ["wingdings 3", WINGDINGS_3],
  ["webdings", WEBDINGS],
  ["symbol", SYMBOL],
]);
/** Fonts of pictures there is no list for here. */
const OTHERS = new Set(["zapfdingbats", "zapf dingbats", "marlett", "mt extra", "bookshelf symbol 7", "wingdings2", "wingdings3"]);

const nameOf = (font: string | undefined) => (font ?? "").trim().toLowerCase();

/** Whether a font's letters are pictures, not letters. */
export function isSymbolFont(font: string | undefined): boolean {
  const name = nameOf(font);
  return FONTS.has(name) || OTHERS.has(name);
}

/** The character a code is. Null for one that's none: half of a character, or a code left to each font for its own pictures. */
const character = (code: number): string | null =>
  code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xf8ff) ? String.fromCodePoint(code) : null;

/**
 * The character a symbol font shows for a code, as Word stores it (F0FE and FE are the same). In any other font the code
 * is the character itself. Null when it's a picture that isn't known here.
 */
export function symbol(font: string | undefined, code: number): string | null {
  const own = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  if (!isSymbolFont(font)) return character(code);
  if (own === 0x20 || code === 0xa0) return " ";
  const name = nameOf(font);
  const known = FONTS.get(name)?.get(own);
  if (known) return known;
  // The Symbol font's figures and punctuation are the usual ones; past its own list, a letter is already Unicode.
  return own > 0xff || (name === "symbol" && own < 0x7f) ? character(own) : null;
}
