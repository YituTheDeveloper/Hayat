import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { NotificationReadDto } from "./notifications.dto.js";
import { NotificationsService } from "./notifications.service.js";

@ApiTags("Notifications")
@Controller("notifications")
@Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "ADMIN", "SUPER_ADMIN")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Req() req: Request & { user: ActorContext }, @Query("unread") unread?: string) { return this.notifications.list(req.user, unread === "true"); }

  @Get("unread-count")
  unreadCount(@Req() req: Request & { user: ActorContext }) { return this.notifications.unreadCount(req.user); }

  @Post("read-all")
  markAllRead(@Req() req: Request & { user: ActorContext }) { return this.notifications.markAllRead(req.user); }

  @Patch(":id/read")
  markRead(@Param("id", ParseUUIDPipe) id: string, @Body() body: NotificationReadDto, @Req() req: Request & { user: ActorContext }) { return this.notifications.markRead(id, body.read, req.user); }

  @Post(":id/dismiss")
  dismiss(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) { return this.notifications.dismiss(id, req.user); }
}
