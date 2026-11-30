// Errors are kept in a small file next to the uploads (not in the database, so
// they are still recorded when the database is what failed). Optionally each
// new kind of error is also posted to a Slack / Discord style webhook.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { uploadsDir } from '../common/upload/image-upload.config';

export interface ErrorEntry {
  at: string;
  source: 'server' | 'browser';
  message: string;
  where: string;
  stack?: string;
}

const MAX_BYTES = 1_000_000;
const ALERT_GAP_MS = 10 * 60_000;
const lastAlert = new Map<string, number>();

// Outside uploads/, which is served to anyone.
export const errorLogFile = () =>
  process.env.ERROR_LOG_FILE || join(dirname(uploadsDir()), 'logs', 'errors.log');

export function recordError(entry: Omit<ErrorEntry, 'at'>) {
  const row: ErrorEntry = {
    at: new Date().toISOString(),
    source: entry.source,
    message: entry.message.slice(0, 500),
    where: entry.where.slice(0, 200),
    stack: entry.stack?.slice(0, 2000),
  };
  try {
    const file = errorLogFile();
    mkdirSync(dirname(file), { recursive: true });
    if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${JSON.stringify(row)}\n`);
  } catch (err) {
    console.error('Could not write the error log', err);
  }
  void alert(row);
}

async function alert(row: ErrorEntry) {
  const url = process.env.ALERT_WEBHOOK_URL;
  const key = `${row.source}:${row.message}`;
  // Browser reports are unauthenticated, so they never page anyone.
  if (!url || row.source !== 'server' || Date.now() - (lastAlert.get(key) ?? 0) < ALERT_GAP_MS) return;
  if (lastAlert.size > 500) lastAlert.clear();
  lastAlert.set(key, Date.now());
  const text = `Morihix HMS error: ${row.message} (${row.where})`;
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, content: text }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
}

export function recentErrors(limit = 200): ErrorEntry[] {
  try {
    return readFileSync(errorLogFile(), 'utf8')
      .trim()
      .split('\n')
      .slice(-limit)
      .reverse()
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as ErrorEntry];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}
