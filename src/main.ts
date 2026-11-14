
import { Logger, Module, ValidationPipe } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { dataSourceOptions } from "./data-source";
import { APP_FILTER, NestFactory } from "@nestjs/core";
import { ConfigModule } from "@nestjs/config";
import { ServeStaticModule } from "@nestjs/serve-static";
import { MulterModule } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import * as path from "path";
import * as session from "express-session";
import * as cookieParser from "cookie-parser";
import * as basicAuth from "express-basic-auth";
import { timingSafeEqual } from "node:crypto";
import { RedisStore } from "connect-redis";
import { createClient } from "redis";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";

import { ValidationFilter } from "@utils/helpers";
import { REFRESH_TTL_SECONDS } from "@utils/auth";
import * as Modules from "@modules";

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...dataSourceOptions,
      migrationsRun: true,
    }),
    ...Object.keys(Modules).map((key) => Modules[key]),
    ConfigModule.forRoot(),
    MulterModule.register({
      dest: "./images",
    }),
    ServeStaticModule.forRoot({
      rootPath: path.join(__dirname, "../images"),
      serveRoot: "/images",
    }),
  ],
  controllers: [],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ValidationFilter,
    },
  ],
})
class Main {}

export const clientOrigins = () =>
    (
        process.env.CLIENT_URL ||
        "http://localhost:3000,http://localhost:3001,http://localhost:5173"
    )
        .split(",")
        .map((origin) => origin.trim());

function safeCompare(a: string, b: string): boolean {
  const aBuffer = Buffer.from(a);
  const bBuffer = Buffer.from(b);

  return (
      aBuffer.length === bBuffer.length &&
      timingSafeEqual(aBuffer, bBuffer)
  );
}

async function bootstrap() {
  const isProduction = process.env.NODE_ENV === "production";

  const swaggerUsername = process.env.SWAGGER_USERNAME;
  const swaggerPassword = process.env.SWAGGER_PASSWORD;

  // Never expose Swagger without credentials in production.
  if (
      isProduction &&
      (!swaggerUsername || !swaggerPassword)
  ) {
    throw new Error(
        "SWAGGER_USERNAME and SWAGGER_PASSWORD are required in production",
    );
  }

  const app = await NestFactory.create<NestExpressApplication>(Main, {
    // Payment webhooks require the original raw body.
    rawBody: true,
    cors: {
      origin: clientOrigins(),
      credentials: true,
    },
  });

  // Allow larger JSON bodies for admin mail attachments.
  app.useBodyParser("json", { limit: "15mb" });

  app.use((req: Request, res: Response, next: NextFunction) => {
    const size = Number(req.headers["content-length"] ?? 0);

    if (
        size > 100 * 1024 &&
        !req.path.startsWith("/admin/mail/")
    ) {
      res.status(413).json({
        statusCode: 413,
        message: "Payload too large",
      });
      return;
    }

    next();
  });

  // Configure reverse proxy trust.
  if (process.env.TRUST_PROXY) {
    app.set(
        "trust proxy",
        Number(process.env.TRUST_PROXY) ||
        process.env.TRUST_PROXY,
    );
  }

  // Redis session storage.
  const sessionRedis = createClient({
    socket: {
      host: process.env.REDIS_HOST || "localhost",
      port: Number(process.env.REDIS_PORT) || 6379,
    },
    password: process.env.REDIS_PASSWORD || undefined,
  });

  sessionRedis.on("error", (error) => {
    console.error("Session redis:", error);
  });

  await sessionRedis.connect();

  app.use(cookieParser());

  app.use(
      session({
        name: "sid",
        secret:
            process.env.SESSION_SECRET ||
            process.env.PRIVATE_KEY!,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        store: new RedisStore({
          client: sessionRedis,
          prefix: "spylingo:sess:",
          ttl: REFRESH_TTL_SECONDS,
        }),
        cookie: {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.COOKIE_SECURE === "true",
          maxAge: REFRESH_TTL_SECONDS * 1000,
        },
      }),
  );

  // Global validation.
  app.useGlobalPipes(new ValidationPipe());

  // HTTP request logging.
  const httpLogger = new Logger("HTTP");

  app.use((req: Request, res: Response, next: NextFunction) => {
    // Monitors poll the probe every few seconds; keep it out of the log.
    if (req.path === "/health") {
      next();
      return;
    }

    const start = Date.now();

    res.on("finish", () => {
      httpLogger.log(
          `${req.method} ${req.originalUrl} ${res.statusCode} ${
              Date.now() - start
          }ms`,
      );
    });

    next();
  });

  // Swagger authentication.
  // Protect the UI and its JSON/YAML specifications.
  if (swaggerUsername && swaggerPassword) {
    app.use(
        ["/docs", "/docs-json", "/docs-yaml"],
        basicAuth({
          challenge: true,
          realm: "Spylingo API Documentation",
          authorizeAsync: false,
          authorizer: (username, password) =>
              safeCompare(username, swaggerUsername) &&
              safeCompare(password, swaggerPassword),
        }),
    );
  }

  // Swagger configuration.
  const swaggerConfig = new DocumentBuilder()
      .setTitle("Spylingo API")
      .setVersion("1.0")
      .addCookieAuth("access_token")
      .build();

  SwaggerModule.setup(
      "docs",
      app,
      SwaggerModule.createDocument(app, swaggerConfig),
  );

  const port = Number(process.env.PORT) || 4000;

  await app.listen(port, "0.0.0.0");

  Logger.log(
      `Server started! Listening on port ${port}`,
      "Bootstrap",
  );
}

bootstrap().catch((error) => {
  console.error("Bootstrap error:", error);
  process.exit(1);
});
