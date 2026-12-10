import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { ApiConsumes, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { ImportsService } from "./imports.service.js";

@ApiTags("Employee data import")
@Controller("imports")
@Roles("HR_ADMIN", "SUPER_ADMIN")
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post("preview")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  preview(@UploadedFile() file: Express.Multer.File, @Body("type") type: "EMPLOYEES" | "HISTORICAL_ALLOCATIONS", @Req() req: Request & { user: ActorContext }) {
    if (type !== "EMPLOYEES" && type !== "HISTORICAL_ALLOCATIONS") throw new BadRequestException("type must be EMPLOYEES or HISTORICAL_ALLOCATIONS.");
    return this.imports.preview(file, type, req.user);
  }

  @Get(":id") getPreview(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) { return this.imports.getPreview(id, req.user); }

  @Post(":id/commit") commit(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }) { return this.imports.commit(id, req.user); }
}
