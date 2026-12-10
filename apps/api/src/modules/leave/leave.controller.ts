import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { AdjustLeaveAllocationDto, CancelLeaveRequestDto, CreateLeaveRequestDto, ReviewLeaveRequestDto } from "./leave.dto.js";
import { LeaveService } from "./leave.service.js";

@ApiTags("Annual leave")
@Controller("leave")
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  @Get("requests")
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  list(@Req() req: Request & { user: ActorContext }, @Query("status") status?: string) { return this.leave.list(req.user, status); }

  @Post("preview")
  @Roles("EMPLOYEE", "HR_ADMIN", "SUPER_ADMIN")
  preview(@Body() body: CreateLeaveRequestDto, @Req() req: Request & { user: ActorContext }) { return this.leave.preview(body, req.user); }

  @Post("requests")
  @Roles("EMPLOYEE", "HR_ADMIN", "SUPER_ADMIN")
  create(@Body() body: CreateLeaveRequestDto, @Req() req: Request & { user: ActorContext }) { return this.leave.create(body, req.user); }

  @Post("requests/:id/review")
  @Roles("DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  review(@Param("id", ParseUUIDPipe) id: string, @Body() body: ReviewLeaveRequestDto, @Req() req: Request & { user: ActorContext }) { return this.leave.review(id, body, req.user); }

  @Post("requests/:id/cancel")
  @Roles("EMPLOYEE", "HR_ADMIN", "SUPER_ADMIN")
  cancel(@Param("id", ParseUUIDPipe) id: string, @Body() body: CancelLeaveRequestDto, @Req() req: Request & { user: ActorContext }) { return this.leave.cancel(id, body, req.user); }

  @Get("balance")
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  balance(@Req() req: Request & { user: ActorContext }, @Query("employeeId") employeeId?: string) { return this.leave.balance(req.user, employeeId); }

  @Post("allocations/:id/adjust")
  @Roles("HR_ADMIN", "SUPER_ADMIN")
  adjust(@Param("id", ParseUUIDPipe) id: string, @Body() body: AdjustLeaveAllocationDto, @Req() req: Request & { user: ActorContext }) { return this.leave.adjustAllocation(id, body, req.user); }
}
