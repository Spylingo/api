import { Injectable, Logger } from "@nestjs/common";
import CreateClient from "ioredis";

// This Redis instance can be shared with other projects, so every key of
// this app lives under its own prefix.
const PREFIX = "spylingo:";

@Injectable()
export class RedisService {
  private logger = new Logger("RedisService");

  private redis;

  constructor() {
    this.redis = new CreateClient({
      host: process.env.REDIS_HOST || "localhost",
      port: Number(process.env.REDIS_PORT) || 6379,
      password: process.env.REDIS_PASSWORD || undefined,
      keyPrefix: PREFIX,
    });

    this.redis.on("error", (err) => this.logger.error("Redis Error", err));
  }

  /** Round trip to the server, used by the health probe. */
  async ping(): Promise<string> {
    return this.redis.ping();
  }

  async set(key: string, value: any, ttlSeconds?: number) {
    const data = JSON.stringify(value);
    if (ttlSeconds) {
      await this.redis.set(key, data, "EX", ttlSeconds);
    } else {
      await this.redis.set(key, data);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    const data = await this.redis.get(key);
    return data ? JSON.parse(data) : null;
  }

  /** Our keys matching a glob such as `game:*`, without the prefix. */
  async scanKeys(pattern: string): Promise<string[]> {
    const found: string[] = [];
    let cursor = "0";
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        "MATCH",
        PREFIX + pattern,
        "COUNT",
        200,
      );
      cursor = next;
      found.push(...keys.map((k: string) => k.slice(PREFIX.length)));
    } while (cursor !== "0");
    return found;
  }

  async getMany<T>(keys: string[]): Promise<(T | null)[]> {
    if (keys.length === 0) {
      return [];
    }
    const data = await this.redis.mget(...keys);
    return data.map((item: string | null) => (item ? JSON.parse(item) : null));
  }

  /** Increments a counter; the TTL starts with the first increment. Returns the new value. */
  async incr(key: string, ttlSeconds: number): Promise<number> {
    const value = await this.redis.incr(key);
    if (value === 1) {
      await this.redis.expire(key, ttlSeconds);
    }
    return value;
  }

  /** Seconds left before the key expires (-2 = no key, -1 = no TTL). */
  async ttl(key: string): Promise<number> {
    return this.redis.ttl(key);
  }

  async expire(key: string, ttlSeconds: number) {
    await this.redis.expire(key, ttlSeconds);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.redis.exists(key)) === 1;
  }

  async delete(key: string) {
    await this.redis.del(key);
  }

  /** Deletes our keys matching a glob such as `client:*` (the prefix is added). */
  async deleteByPattern(pattern: string) {
    let cursor = "0";
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        "MATCH",
        PREFIX + pattern,
        "COUNT",
        200,
      );
      cursor = next;
      if (keys.length) {
        // del() adds the prefix itself, scan() returns full key names
        await this.redis.del(...keys.map((k: string) => k.slice(PREFIX.length)));
      }
    } while (cursor !== "0");
  }
}
