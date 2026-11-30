import { BadRequestException, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recentErrors, recordError } from './error-log';
import { isServerFault } from './error.interceptor';

describe('monitoring', () => {
  const dir = mkdtempSync(join(tmpdir(), 'errlog-'));
  beforeAll(() => (process.env.ERROR_LOG_FILE = join(dir, 'errors.log')));
  afterAll(() => {
    delete process.env.ERROR_LOG_FILE;
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the newest error first', () => {
    recordError({ source: 'server', message: 'one', where: 'a' });
    recordError({ source: 'browser', message: 'two', where: 'b' });
    expect(recentErrors().map((e) => e.message)).toEqual(['two', 'one']);
  });

  it('counts only our own failures', () => {
    expect(isServerFault(new Error('boom'))).toBe(true);
    expect(isServerFault(new InternalServerErrorException())).toBe(true);
    expect(isServerFault(new ServiceUnavailableException())).toBe(false);
    expect(isServerFault(new BadRequestException())).toBe(false);
    expect(isServerFault({ code: 'P2002' })).toBe(false);
  });
});
