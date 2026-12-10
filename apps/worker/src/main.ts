import "reflect-metadata";
import { PgBoss } from "pg-boss";
import { WorkerService } from "./worker.service.js";

try { process.loadEnvFile("../../.env"); } catch { /* deployment environments inject secrets directly */ }

async function bootstrap() {
  const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL_DIRECT or DATABASE_URL is required for the background worker.");
  const boss = new PgBoss({ connectionString, application_name: "hayat-worker", schema: "pgboss" });
  const worker = new WorkerService(connectionString);
  boss.on("error", (error) => process.stderr.write(`[worker] ${error.message}\n`));
  await boss.start();
  await boss.createQueue("hayat.daily-operations");
  await boss.work("hayat.daily-operations", async () => worker.runDailyOperations());
  await boss.schedule("hayat.daily-operations", "5 0 * * *", {}, { tz: "Africa/Addis_Ababa", retryLimit: 5, retryDelay: 60, retryBackoff: true });
  process.stdout.write("Hayat background worker is running; daily processing is scheduled for 00:05 Africa/Addis_Ababa.\n");
  const shutdown = async () => { await boss.stop({ graceful: true, timeout: 30_000 }); await worker.close(); process.exit(0); };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

void bootstrap().catch((error) => { process.stderr.write(`[worker] ${error instanceof Error ? error.stack : String(error)}\n`); process.exitCode = 1; });
