/** 1 → "1 trip", 3 → "3 trips", 4812 → "4,812 trips". */
export function plural(n: number, word: string): string {
  return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
}
