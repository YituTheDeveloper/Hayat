import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { ApiConsumes, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import type { ActorContext } from "@hayat/shared";
import { Roles } from "../../common/security.js";
import { CertificatesService } from "./certificates.service.js";
import { CreateCertificateDto } from "./certificates.dto.js";

@ApiTags("Professional credentials")
@Controller("certificates")
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get()
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  list(@Req() req: Request & { user: ActorContext }, @Query("employeeId") employeeId?: string) { return this.certificates.list(req.user, employeeId); }

  @Post("employees/:employeeId")
  @Roles("EMPLOYEE", "HR_ADMIN", "SUPER_ADMIN")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  create(@Param("employeeId", ParseUUIDPipe) employeeId: string, @Body() body: CreateCertificateDto, @UploadedFile() file: Express.Multer.File, @Req() req: Request & { user: ActorContext }) {
    return this.certificates.create(employeeId, body, file, req.user);
  }

  @Post(":id/review")
  @Roles("HR_ADMIN", "SUPER_ADMIN")
  review(@Param("id", ParseUUIDPipe) id: string, @Body() body: { decision: "VERIFIED" | "REJECTED"; remarks?: string }, @Req() req: Request & { user: ActorContext }) {
    return this.certificates.verify(id, body.decision, body.remarks, req.user);
  }

  @Get(":id/download")
  @Roles("EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "SUPER_ADMIN")
  async download(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request & { user: ActorContext }, @Res() response: Response) {
    const result = await this.certificates.signedDownload(id, req.user);
    if ("url" in result) return response.status(200).json(result);
    response.setHeader("Content-Type", result.mimeType);
    response.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(result.originalFileName)}`);
    response.setHeader("Content-Length", String(result.fileData.length));
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    return response.status(200).send(result.fileData);
  }
}
