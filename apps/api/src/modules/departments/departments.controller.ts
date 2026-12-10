import { Body, Controller, Get, Param, Patch, Post, ParseUUIDPipe, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { CreateDepartmentDto, UpdateDepartmentDto } from "./departments.dto.js";
import { DepartmentsService } from "./departments.service.js";

@ApiTags("Departments")
@Controller("departments")
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  list() { return this.departments.list(); }

  @Post()
  @Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  create(@Body() body: CreateDepartmentDto, @Req() request: Request & { user: ActorContext }) {
    return this.departments.create(body, request.user);
  }

  @Patch(":id")
  @Roles("HR_ADMIN", "ADMIN", "SUPER_ADMIN")
  update(@Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateDepartmentDto, @Req() request: Request & { user: ActorContext }) {
    return this.departments.update(id, body, request.user);
  }
}
