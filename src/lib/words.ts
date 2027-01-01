/** Lower case, without accents, punctuation or emoji, so that "GRUPO!!" and "#grupo" both count as "grupo". */
export const plain = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Whole words only: "chat" is not found inside "chateado". A "word" may also be a short phrase. */
export const hasWord = (text: string, words: string[]) => {
  const t = ` ${plain(text)} `;
  return words.some((w) => t.includes(` ${plain(w)} `));
};

export const splitWords = (s: string) => {
  const seen = new Set<string>();
  return s.split(/[,;\n]/).map((w) => w.trim()).filter((w) => plain(w) && !seen.has(plain(w)) && seen.add(plain(w)));
};
export const bytes = (s: string) => new TextEncoder().encode(s).length;
