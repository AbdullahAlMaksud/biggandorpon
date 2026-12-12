export const articleContentVersion = 4;

// Allow names, acronyms and short labels to stay in their original script.
export function looksUntranslated(text: string) {
  return !/[অ-হড়ঢ়য়]/u.test(text) && (text.match(/[a-z]+/gi)?.length ?? 0) >= 12;
}
