import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { SettingsService } from "./settings.service.js";
import { UpdateLeavePolicyDto, UpsertHolidayDto } from "./settings.dto.js";

@ApiTags("Settings")
@Controller("settings")
@Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get("leave-policy") policy() { return this.settings.getPolicy(); }
  @Put("leave-policy") @Roles("SUPER_ADMIN") updatePolicy(@Body() body: UpdateLeavePolicyDto, @Req() req: Request & { user: ActorContext }) { return this.settings.updatePolicy(body, req.user); }
  @Get("holidays") holidays() { return this.settings.holidayList(); }
  @Post("holidays") @Roles("SUPER_ADMIN") addHoliday(@Body() body: UpsertHolidayDto, @Req() req: Request & { user: ActorContext }) { return this.settings.addHoliday(body, req.user); }
  @Delete("holidays/:id") @Roles("SUPER_ADMIN") removeHoliday(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) { return this.settings.removeHoliday(id, req.user); }
  @Get("departments") departments() { return this.settings.listDepartments(); }
}
