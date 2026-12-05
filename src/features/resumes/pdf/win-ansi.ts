/**
 * The built-in PDF fonts encode Windows-1252 only; any other character comes out as a wrong glyph.
 * So: keep what it covers, spell out common symbols, drop accents it cannot show, else "?".
 */
const EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const SPELLED: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "≥": ">=",
  "≤": "<=",
  "−": "-",
  "‐": "-",
  "‑": "-",
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
};

const covered = (c: string) => {
  const code = c.codePointAt(0) ?? 0;
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || EXTRA.has(c);
};

export function winAnsi(text: string): string {
  return Array.from(text.normalize("NFC").replace(/\s+/g, " "), (c) => {
    if (covered(c)) return c;
    const spelled = SPELLED[c];
    if (spelled) return spelled;
    const bare = c.normalize("NFKD").replace(/\p{M}/gu, "");
    return bare && Array.from(bare).every(covered) ? bare : "?";
  }).join("");
}
