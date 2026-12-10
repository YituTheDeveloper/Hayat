import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Public } from "../../common/security.js";
import { Roles } from "../../common/security.js";
import { PasswordResetsService } from "./password-resets.service.js";
import { ReviewResetRequestDto, SubmitResetRequestDto } from "./password-resets.dto.js";

@ApiTags("Password resets")
@Controller("password-resets")
export class PasswordResetsController {
  constructor(private readonly passwordResets: PasswordResetsService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("request")
  submitRequest(@Body() body: SubmitResetRequestDto) {
    return this.passwordResets.submitRequest(body);
  }

  @Get()
  @Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  listRequests(@Req() req: Request & { user: ActorContext }) {
    return this.passwordResets.listRequests(req.user);
  }

  @Patch(":id/review")
  @Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  reviewRequest(@Param("id", ParseUUIDPipe) id: string, @Body() body: ReviewResetRequestDto, @Req() req: Request & { user: ActorContext }) {
    return this.passwordResets.reviewRequest(id, body, req.user);
  }

  @Post(":id/generate-password")
  @Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  generatePassword(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) {
    return this.passwordResets.generatePassword(id, req.user);
  }

  @Patch(":id/mark-sent")
  @Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  markSent(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) {
    return this.passwordResets.markSent(id, req.user);
  }
}
