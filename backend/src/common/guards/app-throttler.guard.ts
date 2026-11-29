import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

// Every device reaches the API through the web server, so they share one IP.
// Sign-in limits are therefore counted per account, not for the whole venue.
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const path = String(req.path ?? req.url ?? '');
    if (/\/auth\/(pin-)?login$/.test(path)) {
      const account = req.body?.email ?? req.body?.userId;
      if (typeof account === 'string') {
        return `${req.ip}|${account.trim().toLowerCase().slice(0, 160)}`;
      }
    }
    return req.ip as string;
  }
}
