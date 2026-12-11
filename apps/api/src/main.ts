import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module.js";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: false });
  const allowedOrigins = (process.env.WEB_ORIGIN ?? "http://localhost:3000").split(",").map((value) => value.trim()).filter(Boolean);
  if (process.env.NODE_ENV === "production") {
    app.getHttpAdapter().getInstance().set("trust proxy", 1);
  }
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cookieParser());
  app.use((request: Request, response: Response, next: NextFunction) => {
    const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
    const requestOrigin = request.headers.origin;
    if (isMutation && request.cookies?.hayat_session && (!requestOrigin || !allowedOrigins.includes(requestOrigin))) {
      response.status(403).json({ statusCode: 403, message: "Request origin is not allowed." });
      return;
    }
    next();
  });
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));

  if (process.env.NODE_ENV !== "production") {
    const swagger = new DocumentBuilder()
      .setTitle("Hayat Hospital HR API")
      .setDescription("Annual leave and professional credentials management API")
      .setVersion("1.0")
      .addCookieAuth("hayat_session")
      .build();
    SwaggerModule.setup("api/v1/docs", app, SwaggerModule.createDocument(app, swagger));
  }
  app.enableShutdownHooks();
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 4000);
  await app.listen(port);
}

void bootstrap();
