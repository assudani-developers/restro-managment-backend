import { addDaysToDate } from '../../common/time';

export interface Stay {
  checkIn: string;
  checkOut: string;
}

/** Date ranges (end exclusive) on which every room of a type is sold. */
export function soldOutRanges(stays: Stay[], rooms: number, from: string, days: number): Stay[] {
  const ranges: Stay[] = [];
  for (let i = 0; i < days; i++) {
    const night = addDaysToDate(from, i);
    const sold = stays.filter((s) => s.checkIn <= night && night < s.checkOut).length;
    if (sold < rooms) continue;
    const next = addDaysToDate(night, 1);
    const last = ranges[ranges.length - 1];
    if (last?.checkOut === night) last.checkOut = next;
    else ranges.push({ checkIn: night, checkOut: next });
  }
  return ranges;
}

export function toIcal(categoryId: string, ranges: Stay[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const day = (d: string) => d.replace(/-/g, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Morihix HMS//Availability//EN',
    ...ranges.flatMap((r) => [
      'BEGIN:VEVENT',
      `UID:${categoryId}-${day(r.checkIn)}@restrocore`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(r.checkIn)}`,
      `DTEND;VALUE=DATE:${day(r.checkOut)}`,
      'SUMMARY:Not available',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
