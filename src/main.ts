import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseFilters,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { static as files, NextFunction, Request, Response } from "express";
import { compare, hashSync } from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { Histogram, collectDefaultMetrics, register } from "prom-client";
import { AUTH_CLAIMS, JWT_SECRET, SessionGuard } from "./auth.guard";
import { AllExceptionsFilter } from "./error.filter";
import {
  Reading,
  analyse,
  collection,
  collectionHash,
  inspect,
  model,
  recommend,
} from "./evidence";
import { CheckDto, Command, Login } from "./folio";
import { Ledger, db, init } from "./store";

const instanceId = process.env.INSTANCE_ID || hostname();

const credentials = new Map(
  ["curator", "examiner", "historian"].map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (process.env.DATABASE_URL && !pass) {
      throw new Error("Configure role passwords");
    }
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);

const latency = new Histogram({
  name: "palimpsest_http_seconds",
  help: "HTTP latency",
  labelNames: ["method", "status"],
  buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
collectDefaultMetrics();

function parseAt(at?: string): number | undefined {
  if (at === undefined) return undefined;
  if (!/^\d+$/.test(at)) {
    throw new BadRequestException(
      "Query parameter 'at' must be a non-negative integer",
    );
  }
  return Number(at);
}

@Controller()
class PublicController {
  @Get("health")
  async health() {
    try {
      await db.query("SELECT 1");
      return { ok: true, node: instanceId };
    } catch {
      throw new ServiceUnavailableException("Database health check failed");
    }
  }

  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }

  @Post("login")
  async login(@Body() input: Login) {
    if (!(await compare(input.password, credentials.get(input.name)!))) {
      throw new UnauthorizedException("Invalid credentials");
    }
    return {
      role: input.name,
      token: jwt.sign({}, JWT_SECRET, {
        ...AUTH_CLAIMS,
        subject: input.name,
        expiresIn: "45m",
      }),
    };
  }
}

@Controller("api")
@UseGuards(SessionGuard)
class ConsoleApiController {
  constructor(private readonly ledger: Ledger) {}

  @Get("collection")
  collection() {
    return { ...collection, collectionHash, model };
  }

  @Get("folio/:id/plan")
  async plan(@Param("id") id: string, @Query("at") at?: string) {
    const s = await this.ledger.read(id, parseAt(at));
    return recommend(s, s.collection ?? collection, model);
  }

  @Get("folio/:id/analysis")
  async analysis(
    @Param("id") id: string,
    @Query("at") at?: string,
    @Query("omit") omit?: string,
  ) {
    const s = await this.ledger.read(id, parseAt(at));
    const filtered = s.readings.filter((r: Reading) => r.test !== omit);
    return analyse(filtered, s.collection ?? collection, model, {
      folioId: id,
      version: s.version,
      collectionHash: s.collectionHash ?? collectionHash,
    });
  }

  @Post("folio/:id/check")
  async check(@Param("id") id: string, @Body() input: CheckDto) {
    const s = await this.ledger.read(id);
    return inspect(input.key, s.readings, s.collection ?? collection, model);
  }

  @Get("folio/:id")
  state(@Param("id") id: string, @Query("at") at?: string) {
    return this.ledger.read(id, parseAt(at));
  }

  @Get("folio/:id/events")
  events(@Param("id") id: string) {
    return this.ledger.events(id);
  }

  @Post("folio/:id")
  command(
    @Param("id") id: string,
    @Body() c: Command,
    @Req() req: Request & { actor: string },
  ) {
    return this.ledger.apply(id, c, req.actor);
  }
}

@Module({
  controllers: [PublicController, ConsoleApiController],
  providers: [SessionGuard, Ledger],
})
class AppModule {}

async function main() {
  await init();
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(
    (
      req: Request & { requestId?: string },
      res: Response,
      next: NextFunction,
    ) => {
      const request = randomUUID();
      req.requestId = request;
      const stop = latency.startTimer();
      res.setHeader("X-Request-Id", request);
      res.setHeader("X-Node", instanceId);
      res.on("finish", () => {
        const seconds = stop({
          method: req.method,
          status: String(res.statusCode),
        });
        console.log(
          JSON.stringify({
            request,
            node: instanceId,
            method: req.method,
            path: req.path,
            status: res.statusCode,
            seconds,
          }),
        );
      });
      next();
    },
  );
  app.use(files("public"));
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void main();
