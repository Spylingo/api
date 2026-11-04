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
import { RedisStore } from "connect-redis";
import { createClient } from "redis";

import { ValidationFilter } from "@utils/helpers";
import { REFRESH_TTL_SECONDS } from "@utils/auth";
import * as Modules from "@modules";
import { SocketModule } from "modules/socket.module";
import { RedisModule } from "modules/redis.module";

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...dataSourceOptions,
      migrationsRun: true,
    }),
    ...Object.keys(Modules).map((keys) => Modules[keys]),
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
  (process.env.CLIENT_URL || "http://localhost:3000,http://localhost:5173")
    .split(",")
    .map((o) => o.trim());

async function bootstrap() {
  const app = await NestFactory.create(Main, {
    // cookies are only sent cross-origin to an explicit origin, never "*"
    cors: { origin: clientOrigins(), credentials: true },
  });
  // connect-redis speaks the node-redis API, not ioredis
  const sessionRedis = createClient({
    socket: {
      host: process.env.REDIS_HOST || "localhost",
      port: Number(process.env.REDIS_PORT) || 6379,
    },
  });
  sessionRedis.on("error", (e) => console.error("Session redis: ", e));
  await sessionRedis.connect();
  app.use(cookieParser());
  app.use(
    session({
      name: "sid",
      secret: process.env.SESSION_SECRET || process.env.PRIVATE_KEY,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      store: new RedisStore({
        client: sessionRedis,
        prefix: "codenames:sess:",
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
  app.useGlobalPipes(new ValidationPipe());
  const httpLogger = new Logger("HTTP");
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      httpLogger.log(
        `${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`,
      );
    });
    next();
  });
  const swaggerConfig = new DocumentBuilder()
    .setTitle("Codenames API")
    .setVersion("1.0")
    .addCookieAuth("access_token")
    .build();
  SwaggerModule.setup(
    "docs",
    app,
    SwaggerModule.createDocument(app, swaggerConfig),
  );
  await app.listen(Number(process.env.PORT) || 4000);
}

bootstrap()
  .then(() => {
    console.info("Server started to work! Listening on port 4000");
  })
  .catch((e) => {
    console.error("Error: ", e);
    return e;
  });
