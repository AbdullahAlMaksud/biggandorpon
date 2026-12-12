function numerals(text: string) {
  const normalized = text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));
  return (normalized.match(/\d+(?:[,.]\d+)*/g) ?? []).map((value) => value.replaceAll(',', ''));
}

export function assertTranslationNumbers(source: string, translation: string) {
  const remaining = numerals(translation);
  for (const number of numerals(source)) {
    const index = remaining.indexOf(number);
    if (index === -1) throw new Error('Translation changed or omitted a source numeral');
    remaining.splice(index, 1);
  }
  if (remaining.length) throw new Error('Translation added a numeral');
}
