// Calendar helpers. Dates are YYYY-MM-DD strings and are never parsed with the
// local zone, so a date never shifts by a day on a machine in another zone.

export function monthGrid(year: number, month: number): string[] {
  // month is 1-12. Weeks start on Monday. Returns 42 cells (6 weeks).
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(Date.UTC(year, month - 1, 1 - offset + i));
    cells.push(d.toISOString().slice(0, 10));
  }
  return cells;
}

export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function monthLabel(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
