import { Body, Controller, Get, Patch, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public, Roles } from "../../common/security.js";
import { ChangePasswordDto, LoginDto, UpdateCredentialsDto } from "./auth.dto.js";
import { AuthService } from "./auth.service.js";

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Sign in using an HR-provisioned ID and six-digit password" })
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) response: Response) {
    const session = await this.auth.login(body.loginId, body.password);
    response.cookie("hayat_session", session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "none",
      path: "/",
      maxAge: 8 * 60 * 60 * 1000,
    });
    return { user: session.user };
  }

  @Public()
  @Post("logout")
  logout(@Res({ passthrough: true }) response: Response) {
    response.clearCookie("hayat_session", { httpOnly: true, sameSite: "none", secure: process.env.NODE_ENV === "production", path: "/" });
    return { success: true };
  }

  @Get("me")
  getCurrentUser(@Req() request: Request & { user?: unknown }) {
    return { user: request.user };
  }

  @Post("change-password")
  changePassword(@Body() body: ChangePasswordDto, @Req() request: Request & { user: { userId: string } }) {
    return this.auth.changePassword(request.user.userId, body.currentPassword, body.newPassword);
  }

  @Patch("credentials")
  updateCredentials(@Body() body: UpdateCredentialsDto, @Req() request: Request & { user: { userId: string } }) {
    return this.auth.updateCredentials(request.user.userId, body);
  }

  @Post("credentials/regenerate")
  @Roles("HR_ADMIN", "SUPER_ADMIN")
  regenerateCredentials(@Req() request: Request & { user: { userId: string } }) {
    return this.auth.regenerateOwnCredentials(request.user.userId);
  }
}
