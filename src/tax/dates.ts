import type { IsoDate } from "./types.ts";

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface Ymd {
  y: number;
  m: number;
  d: number;
}

export function parseIsoDate(value: string): Ymd | null {
  const match = ISO.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (y < 1000 || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

export function requireIsoDate(value: string): Ymd {
  const parsed = parseIsoDate(value);
  if (!parsed) throw new RangeError(`Not a calendar date (YYYY-MM-DD): ${value}`);
  return parsed;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const { y, m, d } = requireIsoDate(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Both operands are validated; ISO dates then order lexicographically. */
export function isBefore(a: IsoDate, b: IsoDate): boolean {
  requireIsoDate(a);
  requireIsoDate(b);
  return a < b;
}

/** MM-DD-YYYY, the format used on Forms W-8BEN and W-8BEN-E. */
export function toUsFormDate(date: IsoDate): string {
  requireIsoDate(date);
  const [y, m, d] = date.split("-");
  return `${m}-${d}-${y}`;
}

export function ageOn(birth: IsoDate, on: IsoDate): number {
  const b = requireIsoDate(birth);
  const o = requireIsoDate(on);
  const hadBirthday = o.m > b.m || (o.m === b.m && o.d >= b.d);
  return o.y - b.y - (hadBirthday ? 0 : 1);
}
