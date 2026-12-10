import { SetMetadata } from "@nestjs/common";
import type { UserRole } from "@hayat/shared";

export const IS_PUBLIC_KEY = "hayat:public";
export const ROLES_KEY = "hayat:roles";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
