import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { APP_GUARD } from "@nestjs/core";
import { resolve } from "node:path";
import { DatabaseModule } from "./database/database.module.js";
import { JwtAuthGuard, RolesGuard } from "./common/guards.js";
import { HealthController } from "./health/health.controller.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { EmployeesModule } from "./modules/employees/employees.module.js";
import { DepartmentsModule } from "./modules/departments/departments.module.js";
import { LeaveModule } from "./modules/leave/leave.module.js";
import { CertificatesModule } from "./modules/certificates/certificates.module.js";
import { NotificationsModule } from "./modules/notifications/notifications.module.js";
import { ReportsModule } from "./modules/reports/reports.module.js";
import { ImportsModule } from "./modules/imports/imports.module.js";
import { SettingsModule } from "./modules/settings/settings.module.js";
import { AccountsModule } from "./modules/accounts/accounts.module.js";
import { PasswordResetsModule } from "./modules/password-resets/password-resets.module.js";
import { InternalModule } from "./modules/internal/internal.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: resolve(process.cwd(), "../../.env") }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    DatabaseModule,
    AuthModule,
    EmployeesModule,
    DepartmentsModule,
    LeaveModule,
    CertificatesModule,
    NotificationsModule,
    ReportsModule,
    ImportsModule,
    SettingsModule,
    AccountsModule,
    PasswordResetsModule,
    InternalModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
