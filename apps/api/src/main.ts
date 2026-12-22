import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.js";
import { CoreExceptionFilter } from "./common/core-exception.filter.js";

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
  app.setGlobalPrefix("api/v1");
  app.useGlobalFilters(new CoreExceptionFilter());
  app.enableCors({
    origin: process.env.ADMIN_ORIGIN ?? "http://localhost:3000",
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  const port = Number(process.env.API_PORT ?? 4000);
  // Fastify binds 127.0.0.1 by default; 0.0.0.0 keeps Docker/container networking working.
  await app.listen(port, "0.0.0.0");
}

void bootstrap();
