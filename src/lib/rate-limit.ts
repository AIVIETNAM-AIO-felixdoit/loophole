import { isIP } from "node:net";

/** In-memory sliding-window limiter. Per process, so each server instance counts on its own. */

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  /** Keys tracked at most. When full, the key used least recently is evicted. */
  maxKeys?: number;
}

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number };

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
  /** Keys currently tracked. */
  size(): number;
}

export function createRateLimiter({ limit, windowMs, maxKeys = 10_000 }: RateLimitOptions): RateLimiter {
  // Map order is least recently used first, because every check re-inserts its key.
  const hits = new Map<string, number[]>();

  return {
    check(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      hits.delete(key);
      // O(1) per request: drop the oldest keys instead of scanning the whole map.
      while (hits.size >= Math.max(1, maxKeys)) {
        const oldest = hits.keys().next();
        if (oldest.done) break;
        hits.delete(oldest.value);
      }
      if (recent.length >= limit) {
        hits.set(key, recent);
        const retryAfterMs = recent[0] + windowMs - now;
        return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }
      recent.push(now);
      hits.set(key, recent);
      return { ok: true, remaining: limit - recent.length };
    },
    size: () => hits.size,
  };
}

const HOUR_MS = 60 * 60 * 1000;

export const RATE_LIMITS = {
  /** Runs per client address per hour. */
  perAddress: 10,
  /** Runs per hour shared by every request whose address cannot be read. */
  noAddress: 3,
  /** Model-backed runs per server instance per hour. Past it, runs continue without a model. */
  modelRunsPerInstance: 60,
  /** Runs per hour across all instances, counted in the shared store. Past it, runs continue without a model. */
  modelRunsOverall: 120,
  windowMs: HOUR_MS,
} as const;

export interface RunLimiters {
  perAddress: RateLimiter;
  noAddress: RateLimiter;
  modelRuns: RateLimiter;
}

export function createRunLimiters(): RunLimiters {
  return {
    perAddress: createRateLimiter({ limit: RATE_LIMITS.perAddress, windowMs: RATE_LIMITS.windowMs }),
    noAddress: createRateLimiter({ limit: RATE_LIMITS.noAddress, windowMs: RATE_LIMITS.windowMs, maxKeys: 1 }),
    modelRuns: createRateLimiter({ limit: RATE_LIMITS.modelRunsPerInstance, windowMs: RATE_LIMITS.windowMs, maxKeys: 1 }),
  };
}

const holder = globalThis as typeof globalThis & { __loopholeRunLimiters?: RunLimiters };

export function getRunLimiters(): RunLimiters {
  const limiters = holder.__loopholeRunLimiters ?? createRunLimiters();
  holder.__loopholeRunLimiters = limiters;
  return limiters;
}

/** Checks a run request. A null address goes into the one small shared bucket. */
export function checkRunRequest(limiters: RunLimiters, ip: string | null, now?: number): RateLimitResult {
  return ip === null ? limiters.noAddress.check("no-address", now) : limiters.perAddress.check(ip, now);
}

/** Counts one model-backed run against the instance-wide cap. False means run without a model. */
export function takeModelRun(limiters: RunLimiters, now?: number): boolean {
  return limiters.modelRuns.check("instance", now).ok;
}

export const MODEL_CAP_REASON =
  "This server has reached its hourly limit for model-backed runs. Running without a model.";

function validIp(value: string | null | undefined): string | null {
  const ip = value?.trim();
  if (!ip) return null;
  const version = isIP(ip);
  if (version === 0) return null;
  return version === 6 ? ipv6Network(ip) : ip;
}

/** One household or server usually holds a whole IPv6 /64, so the limit counts the network, not the address. */
function ipv6Network(ip: string): string {
  const [head, tail] = ip.toLowerCase().split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  // An embedded IPv4 address fills two groups.
  const width = left.length + right.length + (ip.includes(".") ? 1 : 0);
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - width)).fill("0"), ...right];
  const mapped = groups.slice(0, 5).every((g) => Number.parseInt(g, 16) === 0) && groups[5] === "ffff";
  if (mapped) return ip.toLowerCase();
  return `${groups.slice(0, 4).map((g) => Number.parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/**
 * The client address from headers a proxy controls: x-vercel-forwarded-for (set by Vercel),
 * then x-real-ip, then the right-most x-forwarded-for entry, which the nearest proxy appended.
 * Left-hand x-forwarded-for entries come from the client and are ignored. Null when none is valid.
 */
export function clientIp(headers: Headers): string | null {
  const vercel = validIp(headers.get("x-vercel-forwarded-for")?.split(",")[0]);
  if (vercel) return vercel;
  const real = validIp(headers.get("x-real-ip"));
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",");
  return validIp(forwarded?.[forwarded.length - 1]);
}
