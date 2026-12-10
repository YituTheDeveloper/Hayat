import { Controller, Get, Query, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { ReportsService } from "./reports.service.js";

@ApiTags("Reports")
@Controller("reports")
@Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("overview") overview(@Req() req: Request & { user: ActorContext }) { return this.reports.overview(req.user); }

  @Get("leave.xlsx")
  async leaveWorkbook(@Req() req: Request & { user: ActorContext }, @Res() response: Response) {
    const buffer = await this.reports.leaveWorkbook(req.user);
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Disposition", "attachment; filename=hayat-annual-leave-report.xlsx");
    response.send(buffer);
  }

  @Get("credentials.xlsx")
  async credentialsWorkbook(@Req() req: Request & { user: ActorContext }, @Res() response: Response) {
    const buffer = await this.reports.credentialsWorkbook(req.user);
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    response.setHeader("Content-Disposition", "attachment; filename=hayat-professional-credentials-report.xlsx");
    response.send(buffer);
  }

  @Get("audit")
  @Roles("EMPLOYEE", "HR_ADMIN", "SUPER_ADMIN")
  audit(@Req() req: Request & { user: ActorContext }, @Query("limit") limit?: string) { return this.reports.auditTrail(req.user, Number(limit ?? 200)); }
}
