import { expect, it } from "vitest";
import { hasWord, splitWords } from "@/lib/words";

it("finds whole words, whatever the case, accents or punctuation", () => {
  for (const t of ["grupo", "GRUPO!!", "Quero o grupo 🥋", "#grupo", "grúpo?", "oi,grupo."]) expect(hasWord(t, ["Grupo"])).toBe(true);
  for (const t of ["", "🥋", "grupos", "agrupo", "gru po"]) expect(hasWord(t, ["grupo"])).toBe(false);
  expect(hasWord("me manda  o LINK por favor", ["manda o link"])).toBe(true);
  expect(hasWord("chateado", ["chat"])).toBe(false);
});
it("splits what the user typed", () => {
  expect(splitWords(" grupo, Chat,,GRUPO ; 🥋\nquero o link")).toEqual(["grupo", "Chat", "quero o link"]);
});
