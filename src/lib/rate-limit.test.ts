import { describe, expect, it } from "vitest";
import {
  checkRunRequest,
  clientIp,
  createRateLimiter,
  createRunLimiters,
  RATE_LIMITS,
  takeModelRun,
} from "@/lib/rate-limit";

describe("createRateLimiter", () => {
  it("allows the limit per window per key, then frees slots as they slide out", () => {
    const limiter = createRateLimiter({ limit: 10, windowMs: 3_600_000 });
    const t0 = 1_000_000;
    for (let i = 0; i < 10; i++) expect(limiter.check("1.2.3.4", t0 + i).ok).toBe(true);
    const blocked = limiter.check("1.2.3.4", t0 + 10);
    expect(blocked).toEqual({ ok: false, retryAfterSeconds: 3600 });
    expect(limiter.check("5.6.7.8", t0 + 10).ok).toBe(true);
    expect(limiter.check("1.2.3.4", t0 + 3_600_001).ok).toBe(true);
  });

  it("evicts the least recently used key when full, even if every key is fresh", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 3_600_000, maxKeys: 3 });
    for (let i = 0; i < 50; i++) limiter.check(`10.0.0.${i}`, 1000 + i);
    expect(limiter.size()).toBe(3);
    // Recently used keys are kept; the oldest went first.
    expect(limiter.check("10.0.0.49", 2000).ok).toBe(false);
    expect(limiter.check("10.0.0.0", 2000).ok).toBe(true);
  });
});

describe("clientIp", () => {
  it("prefers the platform header, then x-real-ip, then the right-most forwarded entry", () => {
    expect(
      clientIp(new Headers({ "x-vercel-forwarded-for": "203.0.113.9", "x-real-ip": "198.51.100.1", "x-forwarded-for": "1.1.1.1, 2.2.2.2" })),
    ).toBe("203.0.113.9");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "1.1.1.1, 2.2.2.2" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers({ "x-forwarded-for": "10.0.7.7, 192.0.2.44" }))).toBe("192.0.2.44");
  });

  it("ignores client-supplied left-hand entries, so changing them does not change the bucket", () => {
    const a = clientIp(new Headers({ "x-forwarded-for": "10.0.1.1, 192.0.2.44" }));
    const b = clientIp(new Headers({ "x-forwarded-for": "10.0.2.2, 192.0.2.44" }));
    expect(a).toBe(b);
  });

  it("counts a whole IPv6 /64 as one client", () => {
    const of = (ip: string) => clientIp(new Headers({ "x-real-ip": ip }));
    expect(of("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(of("2001:0db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(of("2001:db8:1:2::1"));
    expect(of("2001:db8:1:3::1")).not.toBe(of("2001:db8:1:2::1"));
    expect(of("::ffff:192.0.2.1")).not.toBe(of("::ffff:192.0.2.2"));
  });

  it("returns null when no valid address is present", () => {
    expect(clientIp(new Headers())).toBeNull();
    expect(clientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBeNull();
    expect(clientIp(new Headers({ "x-real-ip": "unknown" }))).toBeNull();
  });
});

describe("run limits", () => {
  it("puts requests without an address in one small bucket that does not touch real addresses", () => {
    const limiters = createRunLimiters();
    for (let i = 0; i < RATE_LIMITS.noAddress; i++) expect(checkRunRequest(limiters, null, 1000).ok).toBe(true);
    expect(checkRunRequest(limiters, null, 1000).ok).toBe(false);
    expect(checkRunRequest(limiters, "192.0.2.1", 1000).ok).toBe(true);
  });

  it("caps model-backed runs per instance at 60 an hour", () => {
    const limiters = createRunLimiters();
    for (let i = 0; i < 60; i++) expect(takeModelRun(limiters, 1000 + i)).toBe(true);
    expect(takeModelRun(limiters, 2000)).toBe(false);
    expect(takeModelRun(limiters, 1000 + RATE_LIMITS.windowMs + 1)).toBe(true);
  });
});
