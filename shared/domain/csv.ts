/** Dollars with cents and no symbol or commas, as a spreadsheet reads them: "1234.56", "-12.00". */
export function csvAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * A text cell: quoted when it holds a comma, a quote or a line break, and
 * never read as a formula (a leading =, +, -, @ is escaped with ').
 */
export function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
