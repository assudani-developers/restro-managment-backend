import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ensureMasterAdmin } from './master-admin';

@Injectable()
export class MasterAdminBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(MasterAdminBootstrapService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await ensureMasterAdmin(this.prisma, process.env, (m) => this.logger.log(m));
    } catch (err) {
      this.logger.error(
        `Super-admin setup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
