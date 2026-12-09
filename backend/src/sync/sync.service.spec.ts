import { SyncChange, SyncService, syncDue } from './sync.service';

const ch = (
  pkKey: string,
  ts: string,
  op: 'U' | 'D' = 'U',
  tbl = 'menu_items',
): SyncChange => ({
  tbl,
  pk: { id: pkKey },
  pkKey,
  op,
  row: op === 'U' ? { id: pkKey } : null,
  ts,
});

describe('SyncService.compact', () => {
  it('keeps only the newest change per row', () => {
    const out = SyncService.compact([
      ch('a', '2026-01-01T00:00:00.000Z'),
      ch('a', '2026-01-01T00:00:02.000Z', 'D'),
      ch('a', '2026-01-01T00:00:01.000Z'),
      ch('b', '2026-01-01T00:00:00.000Z'),
    ]);
    expect(out).toHaveLength(2);
    expect(out.find((c) => c.pkKey === 'a')?.op).toBe('D');
  });

  it('treats the same key in different tables as different rows', () => {
    const out = SyncService.compact([
      ch('a', '2026-01-01T00:00:00.000Z', 'U', 'orders'),
      ch('a', '2026-01-01T00:00:00.000Z', 'U', 'tables'),
    ]);
    expect(out).toHaveLength(2);
  });
});

describe('syncDue', () => {
  it('sends a waiting change straight away', () => {
    expect(syncDue({ pending: 3, sinceLastCycleMs: 1_000, failures: 0 })).toBe(true);
  });

  it('only fetches from the server every few seconds when idle', () => {
    expect(syncDue({ pending: 0, sinceLastCycleMs: 2_000, failures: 0 })).toBe(false);
    expect(syncDue({ pending: 0, sinceLastCycleMs: 5_000, failures: 0 })).toBe(true);
  });

  it('backs off after failures, but never for more than 15 seconds', () => {
    expect(syncDue({ pending: 5, sinceLastCycleMs: 1_500, failures: 2 })).toBe(false);
    expect(syncDue({ pending: 5, sinceLastCycleMs: 4_500, failures: 2 })).toBe(true);
    expect(syncDue({ pending: 5, sinceLastCycleMs: 14_000, failures: 9 })).toBe(false);
    expect(syncDue({ pending: 5, sinceLastCycleMs: 15_000, failures: 9 })).toBe(true);
  });
});
