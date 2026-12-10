import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { eq } from "drizzle-orm";
import { employees, users } from "@hayat/database";
import { DatabaseService } from "../../database/database.module.js";

interface JwtPayload { sub: string; }

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private readonly database: DatabaseService) {
    const secret = config.get<string>("JWT_SECRET");
    if (!secret || secret.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters.");
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: { cookies?: Record<string, string> } | undefined) => request?.cookies?.hayat_session ?? null,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      issuer: "hayat-hospital",
      audience: "hayat-users",
      secretOrKey: secret,
    });
  }

  async validate(payload: JwtPayload) {
    const [user] = await this.database.db.select({
      userId: users.id,
      loginId: users.loginId,
      role: users.role,
      employeeId: users.employeeId,
      employeeNumber: employees.employeeId,
      departmentId: employees.departmentId,
      active: users.active,
    }).from(users).leftJoin(employees, eq(users.employeeId, employees.id)).where(eq(users.id, payload.sub)).limit(1);
    if (!user || !user.active) throw new UnauthorizedException();
    return {
      userId: user.userId,
      id: user.userId,
      loginId: user.loginId || user.employeeNumber || "",
      role: user.role,
      employeeId: user.employeeId,
      departmentId: user.departmentId,
    };
  }
}
