import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { asc, eq, sql } from "drizzle-orm";
import { auditLogs, departments } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { DatabaseService } from "../../database/database.module.js";
import type { CreateDepartmentDto, UpdateDepartmentDto } from "./departments.dto.js";

@Injectable()
export class DepartmentsService {
  constructor(private readonly database: DatabaseService) {}

  list() {
    return this.database.db.select().from(departments).orderBy(asc(departments.name));
  }

  async create(input: CreateDepartmentDto, actor: ActorContext) {
    const name = input.name.trim();
    if (name.length < 2) throw new BadRequestException("Department name must contain at least two non-space characters.");
    const [duplicate] = await this.database.db.select({ id: departments.id }).from(departments).where(sql`lower(${departments.name}) = lower(${name})`).limit(1);
    if (duplicate) throw new ConflictException("A department with that name already exists.");
    try {
      return await this.database.db.transaction(async (tx) => {
        const [department] = await tx.insert(departments).values({ name }).returning();
        await tx.insert(auditLogs).values({
          actorId: actor.userId,
          actorRole: actor.role,
          action: "DEPARTMENT_CREATED",
          entityType: "department",
          entityId: department.id,
          newState: { name: department.name, active: department.active },
        });
        return department;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException("A department with that name already exists.");
      throw error;
    }
  }

  async update(id: string, input: UpdateDepartmentDto, actor: ActorContext) {
    const [existing] = await this.database.db.select().from(departments).where(eq(departments.id, id)).limit(1);
    if (!existing) throw new NotFoundException("Department not found.");
    const name = input.name?.trim();
    if (name !== undefined && name.length < 2) throw new BadRequestException("Department name must contain at least two non-space characters.");
    if (name !== undefined && name.toLocaleLowerCase() !== existing.name.toLocaleLowerCase()) {
      const [duplicate] = await this.database.db.select({ id: departments.id }).from(departments).where(sql`lower(${departments.name}) = lower(${name})`).limit(1);
      if (duplicate) throw new ConflictException("A department with that name already exists.");
    }
    try {
      return await this.database.db.transaction(async (tx) => {
        const [department] = await tx.update(departments).set({
          ...(name !== undefined ? { name } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
          updatedAt: new Date(),
        }).where(eq(departments.id, id)).returning();
        await tx.insert(auditLogs).values({
          actorId: actor.userId,
          actorRole: actor.role,
          action: "DEPARTMENT_UPDATED",
          entityType: "department",
          entityId: id,
          previousState: { name: existing.name, active: existing.active },
          newState: { name: department.name, active: department.active },
        });
        return department;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException("A department with that name already exists.");
      throw error;
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  const value = error as { code?: string; cause?: { code?: string } };
  return (value.code ?? value.cause?.code) === "23505";
}
