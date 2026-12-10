import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { and, asc, eq, isNull } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { certificates, employees, auditLogs } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { compareEthiopianDates, ethiopianToGregorian, formatGregorianIso } from "@hayat/ethiopian-calendar";
import { DatabaseService } from "../../database/database.module.js";
import { parseEthiopianDate, rejectFutureEthiopianDate } from "../../common/ethiopian-date.js";
import type { CreateCertificateDto } from "./certificates.dto.js";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const acceptedTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);

@Injectable()
export class CertificatesService {
  private readonly bucket = process.env.R2_BUCKET_NAME;
  private readonly storageBackend = (process.env.CERTIFICATE_STORAGE_BACKEND ?? "DATABASE").toUpperCase();
  private readonly client: S3Client;

  constructor(private readonly database: DatabaseService) {
    this.client = new S3Client({
      region: "auto",
      endpoint: process.env.R2_ENDPOINT,
      forcePathStyle: true,
      credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "" },
    });
  }

  async list(actor: ActorContext, employeeId?: string) {
    const target = actor.role === "EMPLOYEE" ? actor.employeeId : employeeId;
    if (!target) throw new BadRequestException("Select an employee to view credentials.");
    const [employee] = await this.database.db.select().from(employees).where(and(eq(employees.id, target), isNull(employees.deletedAt))).limit(1);
    if (!employee) throw new NotFoundException("Employee not found.");
    this.assertEmployeeScope(actor, employee);
    return this.database.db.select({
      id: certificates.id, employeeId: certificates.employeeId, certificateName: certificates.certificateName,
      category: certificates.category, qualificationTitle: certificates.qualificationTitle,
      issuingInstitution: certificates.issuingInstitution, issuingAuthority: certificates.issuingAuthority,
      certificateNumber: certificates.certificateNumber, issueDate: certificates.issueDate,
      issueEtYear: certificates.issueEtYear, issueEtMonth: certificates.issueEtMonth, issueEtDay: certificates.issueEtDay,
      expiresOn: certificates.expiresOn, expiresEtYear: certificates.expiresEtYear,
      expiresEtMonth: certificates.expiresEtMonth, expiresEtDay: certificates.expiresEtDay,
      status: certificates.status, remarks: certificates.remarks, originalFileName: certificates.originalFileName,
      mimeType: certificates.mimeType, fileSize: certificates.fileSize, supersedesId: certificates.supersedesId,
      createdAt: certificates.createdAt,
    }).from(certificates).where(eq(certificates.employeeId, target)).orderBy(asc(certificates.expiresOn));
  }

  async create(employeeId: string, input: CreateCertificateDto, file: Express.Multer.File, actor: ActorContext) {
    if (!file?.buffer?.length) throw new BadRequestException("Attach a PDF, JPG or PNG certificate file.");
    if (file.size > MAX_FILE_BYTES) throw new BadRequestException("Certificate files must be 10 MB or smaller.");
    const [employee] = await this.database.db.select().from(employees).where(and(eq(employees.id, employeeId), isNull(employees.deletedAt))).limit(1);
    if (!employee) throw new NotFoundException("Employee not found.");
    this.assertEmployeeScope(actor, employee);
    if (actor.role === "DEPARTMENT_HEAD" || actor.role === "EMPLOYEE") {
      if (!input.supersedesId && actor.role === "DEPARTMENT_HEAD") throw new ForbiddenException();
    }
    const { fileTypeFromBuffer } = await import("file-type");
    const detected = await fileTypeFromBuffer(file.buffer);
    if (!detected || !acceptedTypes.has(detected.mime)) throw new BadRequestException("The uploaded file content must be PDF, JPG or PNG.");
    const issue = parseEthiopianDate(input.issueDateEt, "Credential issue date");
    rejectFutureEthiopianDate(issue, "Credential issue date");
    const expiry = input.expiresOnEt ? parseEthiopianDate(input.expiresOnEt, "Credential expiration date") : null;
    if (expiry && compareEthiopianDates(expiry, issue) < 0) throw new BadRequestException("Expiration must be on or after the issue date.");
    if (this.storageBackend !== "DATABASE" && this.storageBackend !== "R2") throw new ServiceUnavailableException("Set CERTIFICATE_STORAGE_BACKEND to DATABASE or R2.");
    const useR2 = this.storageBackend === "R2";
    if (useR2 && !this.isR2Configured()) throw new ServiceUnavailableException("Cloudflare R2 needs a valid bucket, endpoint, access key, and secret key.");
    if (input.supersedesId) {
      const [prior] = await this.database.db.select({ id: certificates.id }).from(certificates).where(and(eq(certificates.id, input.supersedesId), eq(certificates.employeeId, employeeId))).limit(1);
      if (!prior) throw new BadRequestException("The certificate being renewed must belong to this employee.");
    }
    const objectKey = `${useR2 ? "employees" : "database"}/${employeeId}/certificates/${randomUUID()}.${detected.ext}`;
    const digest = createHash("sha256").update(file.buffer).digest("hex");
    if (useR2) await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: objectKey, Body: file.buffer, ContentType: detected.mime, Metadata: { sha256: digest, uploadedBy: actor.userId } }));
    try {
      return await this.database.db.transaction(async (tx) => {
        const [created] = await tx.insert(certificates).values({
          employeeId, certificateName: input.certificateName.trim(), category: input.category,
          qualificationTitle: input.qualificationTitle.trim(), issuingInstitution: input.issuingInstitution.trim(),
          issuingAuthority: input.issuingAuthority.trim(), certificateNumber: input.certificateNumber.trim(),
          issueDate: formatGregorianIso(ethiopianToGregorian(issue)), issueEtYear: issue.year, issueEtMonth: issue.month, issueEtDay: issue.day,
          ...(expiry ? { expiresOn: formatGregorianIso(ethiopianToGregorian(expiry)), expiresEtYear: expiry.year, expiresEtMonth: expiry.month, expiresEtDay: expiry.day } : {}),
          status: "PENDING", storageBackend: useR2 ? "R2" : "DATABASE", fileData: useR2 ? null : file.buffer, objectKey, originalFileName: file.originalname.replace(/[\\/\0-\x1f]/g, "_").slice(0, 240),
          mimeType: detected.mime, fileSize: file.size, sha256: digest, supersedesId: input.supersedesId ?? null, createdBy: actor.userId,
        }).returning({ id: certificates.id, employeeId: certificates.employeeId, category: certificates.category, status: certificates.status });
        await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "CERTIFICATE_UPLOADED", entityType: "certificate", entityId: created.id, newState: { employeeId, category: created.category, status: created.status, sha256: digest } });
        return created;
      });
    } catch (error) {
      if (useR2) await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey })).catch(() => undefined);
      throw error;
    }
  }

  async verify(id: string, decision: "VERIFIED" | "REJECTED", remarks: string | undefined, actor: ActorContext) {
    const [existing] = await this.database.db.select({ status: certificates.status, supersedesId: certificates.supersedesId, employeeId: certificates.employeeId }).from(certificates).where(eq(certificates.id, id)).limit(1);
    if (!existing) throw new NotFoundException("Certificate not found.");
    if (existing.status !== "PENDING") throw new BadRequestException("Only pending certificates can be reviewed.");
    return this.database.db.transaction(async (tx) => {
      const [updated] = await tx.update(certificates).set({ status: decision, remarks: remarks?.trim() || null, verifiedBy: actor.userId, verifiedAt: new Date(), updatedAt: new Date() }).where(eq(certificates.id, id)).returning();
      if (decision === "VERIFIED" && existing.supersedesId) await tx.update(certificates).set({ status: "ARCHIVED", updatedAt: new Date() }).where(and(eq(certificates.id, existing.supersedesId), eq(certificates.employeeId, existing.employeeId)));
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: `CERTIFICATE_${decision}`, entityType: "certificate", entityId: id, previousState: { status: existing.status }, newState: { status: decision }, reason: remarks?.trim() || null });
      return updated;
    });
  }

  async signedDownload(id: string, actor: ActorContext) {
    const [record] = await this.database.db.select({ employeeId: certificates.employeeId, storageBackend: certificates.storageBackend, fileData: certificates.fileData, mimeType: certificates.mimeType, originalFileName: certificates.originalFileName, objectKey: certificates.objectKey }).from(certificates).where(eq(certificates.id, id)).limit(1);
    if (!record) throw new NotFoundException("Certificate not found.");
    const [employee] = await this.database.db.select().from(employees).where(eq(employees.id, record.employeeId)).limit(1);
    if (!employee) throw new NotFoundException("Employee not found.");
    this.assertEmployeeScope(actor, employee);
    if (record.storageBackend === "DATABASE") {
      if (!record.fileData) throw new NotFoundException("Certificate file is missing from the database.");
      return { fileData: record.fileData, mimeType: record.mimeType, originalFileName: record.originalFileName };
    }
    if (!this.isR2Configured()) throw new ServiceUnavailableException("Cloudflare R2 needs a valid bucket, endpoint, access key, and secret key.");
    const url = await getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: record.objectKey, ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(record.originalFileName)}` }), { expiresIn: 300 });
    return { url, expiresInSeconds: 300 };
  }

  private isR2Configured() {
    return Boolean(this.bucket && process.env.R2_ENDPOINT && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY
      && !process.env.R2_ACCESS_KEY_ID.startsWith("dev_") && !process.env.R2_SECRET_ACCESS_KEY.startsWith("dev_"));
  }

  private assertEmployeeScope(actor: ActorContext, employee: typeof employees.$inferSelect) {
    if (actor.role === "EMPLOYEE" && actor.employeeId !== employee.id) throw new ForbiddenException();
    if (actor.role === "DEPARTMENT_HEAD" && actor.departmentId !== employee.departmentId) throw new ForbiddenException();
  }
}
