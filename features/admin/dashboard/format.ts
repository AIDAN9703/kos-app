/** 1 → "1 trip", 3 → "3 trips". */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
