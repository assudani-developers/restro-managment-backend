import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ensureMasterAdmin } from './master-admin';
import { ensureBothAdmins } from './set-admins';

@Injectable()
export class MasterAdminBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(MasterAdminBootstrapService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      const log = (m: string) => this.logger.log(m);
      if (!(await ensureBothAdmins(this.prisma, process.env, log))) {
        await ensureMasterAdmin(this.prisma, process.env, log);
      }
    } catch (err) {
      this.logger.error(
        `Super-admin setup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
