import { Controller, Get, Headers, UnauthorizedException } from "@nestjs/common";
import { Public } from "../../common/security.js";
import { WorkerService } from "@hayat/worker/worker.service";

@Controller("internal")
export class InternalController {
  @Public()
  @Get("daily-operations")
  async dailyOperations(@Headers("authorization") authorization?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret || authorization !== `Bearer ${secret}`) throw new UnauthorizedException("Invalid cron secret.");
    const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL_DIRECT or DATABASE_URL is required for daily operations.");
    const worker = new WorkerService(connectionString);
    try {
      return await worker.runDailyOperations();
    } finally {
      await worker.close();
    }
  }
}
