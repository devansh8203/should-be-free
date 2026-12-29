const UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const LARGE_SCALES: Record<string, number> = {
  thousand: 1_000,
  lakh: 100_000,
  lakhs: 100_000,
  lac: 100_000,
  lacs: 100_000,
  million: 1_000_000,
  millions: 1_000_000,
  crore: 10_000_000,
  crores: 10_000_000,
};

function isNumberWord(lower: string): boolean {
  return (
    Object.hasOwn(UNITS, lower) ||
    Object.hasOwn(TENS, lower) ||
    lower === 'hundred' ||
    Object.hasOwn(LARGE_SCALES, lower)
  );
}

function parseWordListToNumber(words: string[]): number | null {
  if (words.length === 0) {
    return null;
  }

  let total = 0;
  let current = 0;
  let hasValue = false;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'and') {
      continue;
    }
    if (w === 'a' || w === 'an') {
      if (!hasValue) {
        current = 1;
        hasValue = true;
      }
      continue;
    }
    if (w in UNITS) {
      current += UNITS[w];
      hasValue = true;
      continue;
    }
    if (w in TENS) {
      current += TENS[w];
      hasValue = true;
      continue;
    }
    if (w === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      hasValue = true;
      continue;
    }
    if (w in LARGE_SCALES) {
      const scale = LARGE_SCALES[w];
      total += (current === 0 ? 1 : current) * scale;
      current = 0;
      hasValue = true;
      continue;
    }
    return null;
  }

  return hasValue ? total + current : null;
}

const FRACTIONAL_SPOKEN_REGEX =
  /\b(?:(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\s+and\s+(?:a\s+)?half|half\s+(?:a\s+)?)\s*(hundred|thousand|lakhs?|lacs?|millions?|crores?)\b/gi;

const SCALE_AND_NUMBER_WORD_REGEX =
  /\b(hundred|thousand|lakhs?|lacs?|millions?|crores?)(\s+)(and)\s+([a-z-]+)\b/gi;

export function findSpokenNumberAndSpans(
  text: string,
): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];

  for (const match of text.matchAll(FRACTIONAL_SPOKEN_REGEX)) {
    if (match.index === undefined) {
      continue;
    }
    const andMatch = /\band\b/i.exec(match[0]);
    if (andMatch) {
      spans.push({
        start: match.index + andMatch.index,
        end: match.index + andMatch.index + andMatch[0].length,
      });
    }
  }

  for (const match of text.matchAll(SCALE_AND_NUMBER_WORD_REGEX)) {
    if (match.index === undefined) {
      continue;
    }
    const nextPieces = match[4]
      .toLowerCase()
      .split('-')
      .filter((p) => p.length > 0);
    if (nextPieces.length > 0 && nextPieces.every((p) => isNumberWord(p))) {
      const andStart = match.index + match[1].length + match[2].length;
      spans.push({
        start: andStart,
        end: andStart + match[3].length,
      });
    }
  }

  return spans;
}

export function expandSpokenNumbers(text: string): string {
  // Pass 1: Fractional phrases like "one and a half thousand", "two and a half lakh", "half a lakh"
  const afterFractions = text.replace(
    FRACTIONAL_SPOKEN_REGEX,
    (
      _full,
      w1: string | undefined,
      w2: string | undefined,
      scaleWord: string,
    ) => {
      const scaleLower = scaleWord.toLowerCase();
      const scale =
        scaleLower === 'hundred' ? 100 : (LARGE_SCALES[scaleLower] ?? 1);
      if (!w1) {
        return String(Math.round(0.5 * scale));
      }
      const baseWords = [w1.toLowerCase()];
      if (w2) {
        baseWords.push(w2.toLowerCase());
      }
      const baseVal = parseWordListToNumber(baseWords) ?? 1;
      return String(Math.round((baseVal + 0.5) * scale));
    },
  );

  // Pass 2: Standard spoken integer sequences (e.g. "two hundred fifty", "two lakh", "twenty-five")
  const tokens = afterFractions.split(/(\s+|(?=[.,!?;:()])|(?<=[.,!?;:()]))/);
  const result: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];
    const cleanPieces = token
      .toLowerCase()
      .split('-')
      .filter((p) => p.length > 0);

    const startsWithArticleScale =
      (token.toLowerCase() === 'a' || token.toLowerCase() === 'an') &&
      (() => {
        let k = i + 1;
        while (k < tokens.length && /^\s+$/.test(tokens[k])) {
          k++;
        }
        const nextLower = tokens[k]?.toLowerCase() ?? '';
        return nextLower === 'hundred' || nextLower in LARGE_SCALES;
      })();

    const startsWithNumberWord =
      cleanPieces.length > 0 &&
      cleanPieces.every((p) => isNumberWord(p)) &&
      /^[a-z-]+$/i.test(token);

    if (!startsWithNumberWord && !startsWithArticleScale) {
      result.push(token);
      i++;
      continue;
    }

    const phraseWords: string[] = [...cleanPieces];
    let lastValidTokenIdx = i;
    let j = i + 1;

    while (j < tokens.length) {
      const sep = tokens[j];
      if (!/^\s+$/.test(sep)) {
        break;
      }
      const nextTok = tokens[j + 1];
      if (!nextTok || !/^[a-z-]+$/i.test(nextTok)) {
        break;
      }
      const nextPieces = nextTok
        .toLowerCase()
        .split('-')
        .filter((p) => p.length > 0);

      if (nextTok.toLowerCase() === 'and') {
        // Peek beyond "and" to verify another number word follows
        let peek = j + 2;
        while (peek < tokens.length && /^\s+$/.test(tokens[peek])) {
          peek++;
        }
        const afterAnd = tokens[peek]?.toLowerCase().split('-')[0] ?? '';
        if (isNumberWord(afterAnd)) {
          phraseWords.push('and');
          j += 2;
          continue;
        }
        break;
      }

      if (nextPieces.length > 0 && nextPieces.every((p) => isNumberWord(p))) {
        phraseWords.push(...nextPieces);
        lastValidTokenIdx = j + 1;
        j += 2;
        continue;
      }
      break;
    }

    const numericVal = parseWordListToNumber(phraseWords);
    if (numericVal !== null) {
      result.push(String(numericVal));
      i = lastValidTokenIdx + 1;
    } else {
      result.push(token);
      i++;
    }
  }

  return result.join('');
}
