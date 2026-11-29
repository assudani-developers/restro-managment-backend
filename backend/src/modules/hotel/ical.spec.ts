import { soldOutRanges, toIcal } from './ical';

describe('availability calendar', () => {
  const stays = [
    { checkIn: '2026-05-01', checkOut: '2026-05-03' },
    { checkIn: '2026-05-02', checkOut: '2026-05-04' },
  ];

  it('blocks only nights where every room is sold', () => {
    expect(soldOutRanges(stays, 2, '2026-05-01', 5)).toEqual([{ checkIn: '2026-05-02', checkOut: '2026-05-03' }]);
  });

  it('merges consecutive nights', () => {
    expect(soldOutRanges(stays, 1, '2026-05-01', 5)).toEqual([{ checkIn: '2026-05-01', checkOut: '2026-05-04' }]);
  });

  it('writes all-day events without guest details', () => {
    const ics = toIcal('c1', [{ checkIn: '2026-05-02', checkOut: '2026-05-03' }]);
    expect(ics).toContain('DTSTART;VALUE=DATE:20260502');
    expect(ics).toContain('SUMMARY:Not available');
  });
});
