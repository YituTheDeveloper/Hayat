import { Injectable, NotFoundException } from "@nestjs/common";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { auditLogs, notifications } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { DatabaseService } from "../../database/database.module.js";

@Injectable()
export class NotificationsService {
  constructor(private readonly database: DatabaseService) {}

  async list(actor: ActorContext, unreadOnly = false) {
    return this.database.db.select().from(notifications).where(and(
      eq(notifications.recipientId, actor.userId), isNull(notifications.dismissedAt),
      ...(unreadOnly ? [isNull(notifications.readAt)] : []),
    )).orderBy(desc(notifications.createdAt)).limit(100);
  }

  async unreadCount(actor: ActorContext) {
    const [row] = await this.database.db.select({ count: count() }).from(notifications)
      .where(and(eq(notifications.recipientId, actor.userId), isNull(notifications.readAt), isNull(notifications.dismissedAt)));
    return { count: Number(row?.count ?? 0) };
  }

  async markRead(id: string, read: boolean, actor: ActorContext) {
    const [existing] = await this.database.db.select().from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.recipientId, actor.userId), isNull(notifications.dismissedAt))).limit(1);
    if (!existing) throw new NotFoundException("Notification not found.");
    const [updated] = await this.database.db.update(notifications).set({ readAt: read ? new Date() : null })
      .where(eq(notifications.id, id)).returning();
    return updated;
  }

  async dismiss(id: string, actor: ActorContext) {
    const [updated] = await this.database.db.update(notifications).set({ dismissedAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.recipientId, actor.userId), isNull(notifications.dismissedAt))).returning();
    if (!updated) throw new NotFoundException("Notification not found.");
    return updated;
  }

  async markAllRead(actor: ActorContext) {
    await this.database.db.update(notifications).set({ readAt: new Date() })
      .where(and(eq(notifications.recipientId, actor.userId), isNull(notifications.readAt), isNull(notifications.dismissedAt)));
    return { success: true };
  }
}
