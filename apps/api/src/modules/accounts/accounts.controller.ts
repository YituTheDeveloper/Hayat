import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext, UserRole } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { AccountsService } from "./accounts.service.js";
import { AccountStatusDto, CreateAccountDto, UpdateAccountDto } from "./accounts.dto.js";

@ApiTags("User accounts")
@Controller("accounts")
@Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get() list() { return this.accounts.list(); }
  @Get("next-id") nextId(@Query("role") role: UserRole) { return this.accounts.nextLoginId(role); }
  @Post() create(@Body() body: CreateAccountDto, @Req() req: Request & { user: ActorContext }) { return this.accounts.create(body, req.user); }
  @Patch(":id") update(@Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateAccountDto, @Req() req: Request & { user: ActorContext }) { return this.accounts.update(id, body, req.user); }
  @Patch(":id/status") setActive(@Param("id", ParseUUIDPipe) id: string, @Body() body: AccountStatusDto, @Req() req: Request & { user: ActorContext }) { return this.accounts.setActive(id, body.active, req.user); }
  @Post(":id/regenerate-password") regeneratePassword(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) { return this.accounts.regeneratePassword(id, req.user); }
}
