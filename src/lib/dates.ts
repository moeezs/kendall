const DAY = 24 * 60 * 60 * 1000;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** SQLite saves UTC times without saying so. */
export function parseSavedDate(saved: string): Date {
  return new Date(`${saved.replace(" ", "T")}Z`);
}

export function isToday(date: Date): boolean {
  return startOfDay(date) === startOfDay(new Date());
}

/** "today", "yesterday" or "December 18". */
export function describeDay(date: Date): string {
  if (isToday(date)) return "today";
  if (startOfDay(date) === startOfDay(new Date(Date.now() - DAY))) return "yesterday";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: sameYear ? undefined : "numeric" });
}

/** "just now", "2 minutes ago" or "1 hour ago". */
export function describeAge(date: Date): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${count(minutes, "minute")} ago`;
  return `${count(Math.floor(minutes / 60), "hour")} ago`;
}

export function count(amount: number, noun: string): string {
  return `${amount} ${noun}${amount === 1 ? "" : "s"}`;
}
