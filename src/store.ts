import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Counter } from "prom-client";
import { createClient } from "redis";
import {
  Column,
  DataSource,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from "typeorm";
import { collectionHash, model } from "./evidence";
import { Command, State, decide, opening, view } from "./folio";

@Entity()
export class Folio {
  @PrimaryColumn() id!: string;
  @Column("simple-json") state!: State;
}

@Entity()
@Index(["folio", "version"], { unique: true })
@Index(["folio", "key"], { unique: true })
export class Decision {
  @PrimaryGeneratedColumn() seq!: number;
  @Column() folio!: string;
  @Column() version!: number;
  @Column() actor!: string;
  @Column() key!: string;
  @Column("simple-json") command!: Command;
  @Column("simple-json") snapshot!: State;
  @Column("simple-json", { nullable: true }) response!: ReturnType<
    typeof view
  > | null;
  @Column({ nullable: true }) collectionHash!: string;
  @Column({ nullable: true }) modelVersion!: string;
  @Column() at!: string;
}

const url = process.env.DATABASE_URL;
const common = {
  entities: [Folio, Decision],
  synchronize: !url,
};

export const db = new DataSource(
  url
    ? { type: "postgres", url, ...common }
    : {
        type: "sqljs",
        location: process.env.DB_FILE || "palimpsest.sqlite",
        autoSave: true,
        ...common,
      },
);

const hits = new Counter({
  name: "palimpsest_cache_reads_total",
  help: "Read paths",
  labelNames: ["result"],
});

const commits = new Counter({
  name: "palimpsest_decisions_total",
  help: "Decisions",
  labelNames: ["action"],
});

export const cache = process.env.REDIS_URL
  ? createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true })
  : null;
cache?.on("error", () => console.warn("Cache offline"));

export async function init() {
  if (!db.isInitialized) await db.initialize();
  if (cache && !cache.isOpen) {
    void cache.connect().catch(() => console.warn("Cache unavailable"));
  }
}

function sameCommand(a: Command, b: Command): boolean {
  return (
    a.key === b.key &&
    a.version === b.version &&
    a.action === b.action &&
    (a.test ?? null) === (b.test ?? null) &&
    (a.answer ?? null) === (b.answer ?? null) &&
    (a.reason ?? null) === (b.reason ?? null)
  );
}

function mapDbError(err: unknown): never {
  const code = (err as { code?: string })?.code;
  if (code === "55P03") {
    throw new ConflictException(
      "Folio is currently locked by another decision",
    );
  }
  if (code === "23505") {
    throw new ConflictException("Concurrent version or command key conflict");
  }
  if (
    code === "ECONNREFUSED" ||
    code === "57P01" ||
    code === "08006" ||
    (err instanceof Error && /connect|closed|terminated/i.test(err.message))
  ) {
    throw new ServiceUnavailableException("Authoritative database unavailable");
  }
  throw err;
}

@Injectable()
export class Ledger {
  private tail = Promise.resolve();

  async events(id: string) {
    try {
      return await db
        .getRepository(Decision)
        .find({ where: { folio: id }, order: { version: "ASC" } });
    } catch (err) {
      mapDbError(err);
    }
  }

  async read(id: string, cut?: number) {
    let folioRow: Folio | null = null;
    try {
      folioRow = await db.getRepository(Folio).findOneBy({ id });
    } catch (err) {
      mapDbError(err);
    }

    const latestState = folioRow?.state ?? opening();
    const latestVersion = latestState.version;

    if (cut !== undefined) {
      if (!Number.isInteger(cut) || cut < 0 || cut > latestVersion) {
        throw new BadRequestException("Unknown version");
      }
    }

    const targetVersion = cut ?? latestVersion;
    const cacheKey = `folio:${id}:v${targetVersion}`;
    const cached = cache?.isReady
      ? await cache.get(cacheKey).catch(() => null)
      : null;

    if (cached) {
      hits.inc({ result: "hit" });
      return JSON.parse(cached);
    }
    hits.inc({ result: "miss" });

    let state = latestState;
    if (cut !== undefined && cut !== latestVersion) {
      if (cut === 0) {
        const first = await db
          .getRepository(Decision)
          .findOne({ where: { folio: id, version: 1 } });
        state = first?.snapshot?.collection
          ? opening(first.snapshot.collection, first.snapshot.collectionHash)
          : opening();
      } else {
        const ev = await db
          .getRepository(Decision)
          .findOne({ where: { folio: id, version: cut } });
        if (!ev) throw new BadRequestException("Unknown version");
        state = ev.snapshot;
      }
    }

    const data = view(state, id);
    if (cache?.isReady) {
      await cache
        .set(cacheKey, JSON.stringify(data), { EX: 60 })
        .catch(() => null);
    }
    return data;
  }

  async apply(id: string, c: Command, actor: string) {
    const run = async () => {
      try {
        return await db.transaction(async (manager) => {
          const repo = manager.getRepository(Folio);
          if (url) {
            await manager.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
              id,
            ]);
            await manager.query("SET LOCAL lock_timeout = '3000ms'");
          }
          let folio = await repo.findOne({
            where: { id },
            ...(url ? { lock: { mode: "pessimistic_write" as const } } : {}),
          });
          if (!folio) folio = repo.create({ id, state: opening() });

          const journal = manager.getRepository(Decision);
          const prev = await journal.findOneBy({ folio: id, key: c.key });
          if (prev) {
            if (prev.actor !== actor || !sameCommand(prev.command, c)) {
              throw new ConflictException(
                "Command key reused with different actor or payload",
              );
            }
            return {
              response: prev.response ?? view(prev.snapshot, id),
              replayed: true,
            };
          }

          folio.state = decide(folio.state, c, actor);
          const response = view(folio.state, id);
          await repo.save(folio);
          await journal.insert({
            folio: id,
            version: folio.state.version,
            key: c.key,
            actor,
            command: c,
            snapshot: folio.state,
            response,
            collectionHash: folio.state.collectionHash ?? collectionHash,
            modelVersion: model.version,
            at: new Date().toISOString(),
          });
          return { response, replayed: false };
        });
      } catch (err) {
        mapDbError(err);
      }
    };

    const op = url ? run() : this.tail.then(run);
    if (!url) {
      this.tail = op.then(
        () => {},
        () => {},
      );
    }
    const { response, replayed } = await op;
    if (!replayed) {
      commits.inc({ action: c.action });
      if (cache?.isReady) {
        await cache
          .set(`folio:${id}:v${response.version}`, JSON.stringify(response), {
            EX: 60,
          })
          .catch(() => null);
      }
    }
    return response;
  }
}
