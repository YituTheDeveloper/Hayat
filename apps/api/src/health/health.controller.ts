import { Controller, Get } from "@nestjs/common";
import { Public } from "../common/security.js";

@Controller("health")
export class HealthController {
  @Public()
  @Get()
  getHealth() {
    return { status: "ok", service: "hayat-api", timestamp: new Date().toISOString() };
  }
}
