import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { CreateEmployeeDto, EmployeeQueryDto, UpdateEmployeeDto } from "./employees.dto.js";
import { EmployeesService } from "./employees.service.js";

@ApiTags("Employees")
@Controller("employees")
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  list(@Query() query: EmployeeQueryDto, @Req() request: Request & { user: ActorContext }) {
    return this.employees.list(request.user, query);
  }

  @Get(":id")
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  profile(@Param("id", ParseUUIDPipe) id: string, @Req() request: Request & { user: ActorContext }) {
    return this.employees.getProfile(id, request.user);
  }

  @Post()
  @Roles("HR_ADMIN", "SUPER_ADMIN")
  create(@Body() body: CreateEmployeeDto, @Req() request: Request & { user: ActorContext }) {
    return this.employees.create(body, request.user);
  }

  @Patch(":id")
  @Roles("HR_ADMIN", "SUPER_ADMIN")
  update(@Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateEmployeeDto, @Req() request: Request & { user: ActorContext }) {
    return this.employees.update(id, body, request.user);
  }

  @Delete(":id")
  @Roles("SUPER_ADMIN")
  softDelete(@Param("id", ParseUUIDPipe) id: string, @Body("reason") reason: string, @Req() request: Request & { user: ActorContext }) {
    return this.employees.softDelete(id, request.user, reason);
  }
}
